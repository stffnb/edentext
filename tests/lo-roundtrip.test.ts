// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// LibreOffice round-trip leg: editor JSON -> buildOdt -> `soffice --convert-to odt`
// re-save -> importOdt -> compare. Requires soffice on PATH; the whole suite self-skips
// when it is absent (so plain `npm test` / CI stay green).
import { describe, it, expect } from 'vitest';
import { writeFileSync, readFileSync, mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync, execSync } from 'node:child_process';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../src/lib/export/odt';
import { importOdt } from '../src/lib/import/odt';
import { builtinStyleSheet, resolveStyle } from '../src/lib/styles/styleSheet';
import { DEFAULT_OUTLINE_LEVEL } from '../src/lib/styles/outlineNumbering';
import { getSchema } from '@tiptap/core';
import { extensions } from '../src/lib/editor/extensions';
import { rtfDocument } from '../src/lib/export/rtf';
import { kitchenSinkDoc, kitchenSinkOptions, kitchenSinkSheet } from './kitchenSink';
import { shownText, lostWords, words } from './shownText';
import { settledDoc } from '../src/lib/editor/extensions/trackChanges';

type N = any;

function hasSoffice(): boolean {
  try { execSync('command -v soffice', { stdio: 'ignore' }); return true; }
  catch { return false; }
}
const SOFFICE = hasSoffice();
// A fresh directory per run, so two checkouts can run this leg at once.
const RT = mkdtempSync(join(tmpdir(), 'lo-rt-'));

function check(label: string, cond: boolean, detail?: unknown) {
  expect.soft(cond, detail !== undefined ? `${label} — ${JSON.stringify(detail)}` : label).toBe(true);
}

const T = (text: string, ...marks: N[]): N => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const P = (attrs: N | null, ...content: N[]): N => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) });
const LI = (...content: N[]): N => ({ type: 'listItem', content });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const IMGN = (width: number, height: number, alt?: string, rotation?: number, wrap?: string): N =>
  ({ type: 'image', attrs: {
    src: PNG, width, height,
    ...(alt ? { alt } : {}), ...(rotation ? { rotation } : {}), ...(wrap ? { wrap } : {}),
  } });
const TBX = (attrs: N, ...content: N[]): N => ({ type: 'textBox', attrs, content });
// A box is inline, so it rides a paragraph of its own.
const PBX = (attrs: N, ...content: N[]): N => ({ type: 'paragraph', content: [TBX(attrs, ...content)] });
const boxesIn = (n: N, out: N[] = []): N[] => {
  if (n?.type === 'textBox') out.push(n);
  for (const c of n?.content ?? []) boxesIn(c, out);
  return out;
};

const margins = { top: 3, bottom: 2, left: 2.5, right: 1.5 };

const fixture: N = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [T('LO Round Trip')] },
    P(null,
      T('Plain '),
      T('bold', { type: 'bold' }),
      T(' italic', { type: 'italic' }),
      T(' colored', { type: 'textStyle', attrs: { color: '#C00000' } }),
      T(' marked', { type: 'highlight', attrs: { color: '#FFFF00' } }),
      T(' arial14', { type: 'textStyle', attrs: { fontFamily: 'Arial', fontSize: '14pt' } }),
    ),
    // A language on the paragraph and on a run inside it — both are fo:language in a
    // text-properties block, and LibreOffice must hand both back unchanged.
    P({ lang: 'en-US' },
      T('An English paragraph with a '),
      T('mot français', { type: 'textStyle', attrs: { lang: 'fr-FR' } }),
      T(' inside it'),
    ),
    // Character effects: LibreOffice must read back what we write for each of them.
    P(null,
      T('caps ', { type: 'textStyle', attrs: { caps: 'uppercase' } }),
      T('petite ', { type: 'textStyle', attrs: { caps: 'smallCaps' } }),
      T('dotted ', { type: 'underline', attrs: { lineStyle: 'dotted', lineColor: '#FF0000' } }),
      T('twice ', { type: 'underline', attrs: { lineStyle: 'double' } }),
      T('crossed ', { type: 'strike', attrs: { lineStyle: 'double' } }),
      T('stressed ', { type: 'textStyle', attrs: { emphasis: 'dot below' } }),
      T('outlined ', { type: 'textStyle', attrs: { outline: true } }),
      T('shadowed ', { type: 'textStyle', attrs: { shadow: true } }),
      T('both ', { type: 'textStyle', attrs: { outline: true, shadow: true } }),
      T('embossed ', { type: 'textStyle', attrs: { relief: 'embossed' } }),
      T('engraved ', { type: 'textStyle', attrs: { relief: 'engraved' } }),
      // 4pt at 16pt is a whole 25%, the unit ODF stores it in — LibreOffice rounds
      // the percentage when it re-saves, so a fractional one comes back a notch off.
      T('spaced ', { type: 'textStyle', attrs: { letterSpacing: 1.5 } }),
      T('boxed ', { type: 'textStyle', attrs: { textBorder: '1.5pt solid #FF0000', textBorderPadding: 4 } }),
      T('raised', { type: 'textStyle', attrs: { fontSize: '16pt', textPosition: 4 } }),
    ),
    P({ textAlign: 'justify', lineHeight: '1.5', spaceBefore: 12, spaceAfter: 18 }, T('spaced')),
    P({ indent: 2.5 }, T('indented')),
    P(null, T('line one'), { type: 'hardBreak' }, T('line two')),
    P(null, T('logo: '), IMGN(100, 50, 'Logo')),
    P(null, T('rotated: '), IMGN(120, 80, 'Rotated', 30)),
    // A mirrored picture stays one: with no parent style LibreOffice makes it a drawing
    // shape and loses a vertical mirror.
    P(null, T('flipped: '), { type: 'image', attrs: { src: PNG, width: 60, height: 30, flipV: true } },
      { type: 'image', attrs: { src: PNG, width: 60, height: 30, flipH: true, flipV: true } }),
    P(null, T('wrapped '), IMGN(90, 60, 'Float', 0, 'left'), T(' text beside it')),
    { type: 'orderedList', attrs: { listStyleType: 'upper-roman-paren' }, content: [
      LI(P(null, T('first'))),
      LI(P({ textAlign: 'center' }, T('centered'))),
    ] },
    { type: 'bulletList', attrs: { indent: 2.5 }, content: [
      LI(P(null, T('shifted a'))),
      LI(P(null, T('shifted b'))),
    ] },
    { type: 'bulletList', content: [
      LI(P(null, T('bullet')), { type: 'orderedList', attrs: { listStyleType: 'lower-alpha-paren' }, content: [
        LI(P(null, T('nested alpha'))),
      ] }),
    ] },
    { type: 'table', content: [
      { type: 'tableRow', attrs: { rowHeight: 60 }, content: [
        { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [120] }, content: [
          { type: 'heading', attrs: { level: 3 }, content: [T('Cell head')] },
          P(null, T('cell para')),
          { type: 'bulletList', content: [LI(P(null, T('cell bullet')))] },
        ] },
        { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [240] }, content: [P(null, T('B1'), IMGN(80, 40))] },
      ] },
      { type: 'tableRow', content: [
        { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [120] }, content: [P(null, T('A2'))] },
        { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [240], borderTop: 'none', borderRight: '2.25pt solid #FF0000' }, content: [P(null, T('B2'))] },
      ] },
    ] },
    // A list and a nested image survive only in a Writer text frame — a drawing-object
    // text box flattens both, so this guards the Frame-parent discriminator.
    PBX({ width: 288, height: 96, fillColor: '#FFFFFF', strokeColor: '#000000', strokeWidthPt: 1 },
      P(null, T('box text')),
      { type: 'bulletList', content: [LI(P(null, T('box bullet')))] },
      P(null, T('second para'), IMGN(40, 20))),
    PBX({ width: 192, height: 96, wrap: 'right', shapeKind: 'ellipse', fillColor: '#FFEE00', strokeColor: '#FF0000', strokeWidthPt: 2.25, rotation: 30 },
      P(null, T('in ellipse'))),
    P(null, T('The end.')),
  ],
};

// --- same normalization as roundtrip.test.ts, with LibreOffice unit-noise tolerances ---
const DEFAULTS: Record<string, unknown> = {
  textAlign: 'left', lineHeight: null, spaceBefore: null, spaceAfter: null,
  listStyleType: 'decimal', start: 1, rowHeight: null, colspan: 1, rowspan: 1, type: null,
  shapeKind: 'textbox', fillColor: '#FFFFFF', strokeColor: '#000000', strokeWidthPt: 1,
};
function normalize(node: N, inBox = false): N {
  const out: N = { type: node.type };
  if (node.text != null) out.text = node.text;
  if (node.marks?.length) {
    const marks = node.marks.map((m: N) => {
      const mm: N = { type: m.type };
      const attrs = Object.fromEntries(Object.entries(m.attrs ?? {}).filter(([, v]) => v != null));
      if (inBox) delete attrs.lang;
      if (Object.keys(attrs).length) mm.attrs = attrs;
      return mm;
    }).filter((m: N) => m.type !== 'textStyle' || m.attrs)
      .sort((a: N, b: N) => a.type.localeCompare(b.type));
    if (marks.length) out.marks = marks;
  }
  const attrs: N = {};
  for (const [k, v] of Object.entries(node.attrs ?? {})) {
    if (v == null || (k in DEFAULTS && DEFAULTS[k] === v)) continue;
    if (k === 'colwidth') { attrs.colwidth = 'CW'; continue; }
    if (k === 'rowHeight') { attrs.rowHeight = Math.round((v as number) / 3) * 3; continue; } // ±3px unit noise
    if (k === 'src') { attrs.src = 'IMG'; continue; } // LibreOffice may re-encode / rename the picture
    if (k === 'width' || k === 'height') { attrs[k] = Math.round((v as number) / 3) * 3; continue; } // ±unit noise
    if (k === 'rotation') { attrs.rotation = 'R'; continue; } // exact angle checked leniently below
    if (k === 'wrap') { attrs.wrap = 'W'; continue; } // float survives; exact mode checked leniently
    if (k === 'zIndex') continue; // LibreOffice numbers every object afresh; wrap-through.test.ts keeps the order
    if (k === 'strokeWidthPt') { attrs.strokeWidthPt = Math.round((v as number) * 4) / 4; continue; } // pt↔in noise
    // Cell borders: LO re-saves widths with pt↔cm noise; quantize to 0.25pt steps.
    if (k.startsWith('border') && typeof v === 'string' && v !== 'none') {
      const bm = /^([\d.]+)pt solid (#[0-9A-F]{6})$/i.exec(v);
      if (bm) { attrs[k] = `${Math.round(parseFloat(bm[1]) * 4) / 4}pt solid ${bm[2].toUpperCase()}`; continue; }
    }
    if (k === 'fillColor' || k === 'strokeColor') { attrs[k] = typeof v === 'string' ? v.toUpperCase() : v; continue; }
    // LO re-parents text-box paragraphs onto its Frame-contents style (margin 0), so
    // an explicit spaceAfter 0 comes back where Standard's default was suppressed.
    if (k === 'spaceAfter' && v === 0) continue;
    // A shape's text carries the document language spelled out; LibreOffice hands it back
    // on the runs and stamps its own locale on the paragraph, so neither is compared.
    if (k === 'lang' && inBox) continue;
    // An import states a wrapped frame's place at its paragraph's top, which the editor leaves out.
    if (k === 'wrapOffsetY' && v === 0 && /^(left|right|topBottom)$/.test(node.attrs!.wrap)) continue;
    attrs[k] = v;
  }
  if (Object.keys(attrs).length) out.attrs = attrs;
  if (node.content?.length) {
    const mapped = node.content.map((c: N) => normalize(c, inBox || node.type === 'textBox'));
    // LibreOffice re-anchors paragraph-anchored (floating) frames to the paragraph
    // start; a float's inline position is visually meaningless, so canonicalize it.
    const isFloat = (c: N) => c.type === 'image' && c.attrs?.wrap;
    const ordered = [...mapped.filter(isFloat), ...mapped.filter((c: N) => !isFloat(c))];
    const kids: N[] = [];
    for (const c of ordered) {
      const prev = kids[kids.length - 1];
      if (prev && prev.type === 'text' && c.type === 'text' &&
          JSON.stringify(prev.marks ?? null) === JSON.stringify(c.marks ?? null)) prev.text += c.text;
      else kids.push(c);
    }
    out.content = kids;
  }
  return out;
}
function firstDiff(a: N, b: N, path = '$'): string | null {
  if (typeof a !== typeof b) return `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  if (typeof a !== 'object' || a === null || b === null) {
    return Object.is(a, b) ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = firstDiff(a[k], b[k], `${path}.${k}`);
    if (d) return d;
  }
  return null;
}

// Generous per-test timeouts: a cold soffice start under a parallel `npm test`
// run easily exceeds vitest's 5s default.
describe.skipIf(!SOFFICE)('LibreOffice round-trip (needs soffice on PATH)', () => {
  it('survives a `soffice --convert-to odt` re-save of the body document', { timeout: 180000 }, async () => {
    // An explicit document language: LibreOffice stamps its own locale as the default
    // otherwise, and a paragraph language equal to that default is inherited, not written.
    const bytes = await buildOdt(fixture, margins, 'landscape', undefined, { language: 'de', country: 'DE' });
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/doc.odt`, bytes);

    execSync(`soffice --headless --convert-to odt --outdir ${RT}/out ${RT}/doc.odt`, { stdio: 'pipe', timeout: 120000 });
    const resaved = new Uint8Array(readFileSync(`${RT}/out/doc.odt`));

    const res = importOdt(resaved);
    check('LO: no warnings', res.warnings.length === 0, res.warnings);
    check('LO: orientation', res.orientation === 'landscape', res.orientation);
    const m = res.margins!;
    check('LO: margins', !!m && Math.abs(m.top - 3) < 0.03 && Math.abs(m.bottom - 2) < 0.03 &&
      Math.abs(m.left - 2.5) < 0.03 && Math.abs(m.right - 1.5) < 0.03, m);

    const diff = firstDiff(normalize(fixture), normalize(res.content));
    check('LO: document JSON round-trips', diff === null, diff);

    // Rotation survives LibreOffice. Allow its 360-complement in case LO flips the sign.
    const imgs: N[] = [];
    (function walk(n: N) { if (n.type === 'image') imgs.push(n); for (const c of n.content ?? []) walk(c); })(res.content);
    const rot = imgs.find((i: N) => i.attrs?.rotation)?.attrs?.rotation ?? 0;
    check('LO: image rotation survives (~30°)', Math.abs(rot - 30) <= 2 || Math.abs(rot - 330) <= 2, rot);
    const floated = imgs.find((i: N) => i.attrs?.wrap && i.attrs.wrap !== 'inline');
    check('LO: image text-wrap survives', !!floated, imgs.map((i: N) => i.attrs?.wrap));

    // Text boxes: geometry, colors and shape kind must survive the LO re-save.
    const boxes = boxesIn(res.content);
    check('LO: both text boxes survive', boxes.length === 2, (res.content.content ?? []).map((n: N) => n.type));
    const [plain, ellipse] = boxes;
    check('LO: box geometry survives (288×96)', Math.abs((plain?.attrs?.width ?? 0) - 288) <= 3 && Math.abs((plain?.attrs?.height ?? 0) - 96) <= 3, plain?.attrs);
    check('LO: box content survives (para, list, para)', plain?.content?.length === 3
      && plain?.content?.[1]?.type === 'bulletList', plain?.content?.map((n: N) => n.type));
    check('LO: box keeps its nested image', JSON.stringify(plain).includes('"image"'), plain?.content);
    check('LO: ellipse kind + fill survive', ellipse?.attrs?.shapeKind === 'ellipse' && String(ellipse?.attrs?.fillColor).toUpperCase() === '#FFEE00', ellipse?.attrs);
    const brot = ellipse?.attrs?.rotation ?? 0;
    check('LO: ellipse rotation survives (~30°)', Math.abs(brot - 30) <= 2 || Math.abs(brot - 330) <= 2, brot);
    check('LO: ellipse wrap survives', !!ellipse?.attrs?.wrap && ellipse.attrs.wrap !== 'inline', ellipse?.attrs);
  });

  it('survives a `soffice` re-save of the header/footer geometry', { timeout: 180000 }, async () => {
    const header: N = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'right' }, content: [
      T('Bericht ', { type: 'bold' }, { type: 'textStyle', attrs: { color: '#C00000' } }),
      T('2026'),
    ] }] };
    const footer: N = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [
      T('Seite '), { type: 'pageNumber' }, T(' von '), { type: 'pageCount' },
    ] }] };
    const hfMargins = { top: 2.54, bottom: 2.54, left: 2, right: 2 };
    // Non-default edge distances must survive LibreOffice (they become the ODF page
    // margin; min-height fills the rest so the body stays at 2.54cm).
    const hfBytes = await buildOdt(fixture, hfMargins, 'portrait', { header, footer, pageCount: 4, headerDistanceCm: 0.8, footerDistanceCm: 1.6 });
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/hf.odt`, hfBytes);
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/hfout ${RT}/hf.odt`, { stdio: 'pipe', timeout: 120000 });
    const hfResaved = new Uint8Array(readFileSync(`${RT}/hfout/hf.odt`));

    // Diagnostic: how LibreOffice rewrote the header/footer geometry.
    const loStyles = strFromU8(unzipSync(hfResaved)['styles.xml']);
    const geo = loStyles.match(/<style:(header|footer)-style>[\s\S]*?<\/style:\1-style>/g);
    console.log('  [LO header/footer geometry]', geo?.join(' ') ?? '(none)');

    const hfRes = importOdt(hfResaved);
    check('LO hf: header text + bold/color', !!hfRes.header && JSON.stringify(hfRes.header).includes('Bericht'), hfRes.header);
    check('LO hf: header right-aligned', hfRes.header?.content?.[0]?.attrs?.textAlign === 'right', hfRes.header?.content?.[0]?.attrs);
    const fPara = hfRes.footer?.content?.[0];
    check('LO hf: footer page-number field survives', fPara?.content?.some((n: N) => n.type === 'pageNumber'), fPara);
    check('LO hf: footer page-count field survives', fPara?.content?.some((n: N) => n.type === 'pageCount'), fPara);
    check('LO hf: footer centered', fPara?.attrs?.textAlign === 'center', fPara?.attrs);
    // The geometry trap: body margins must come back ≈ the originals (2.54cm).
    const hm = hfRes.margins!;
    check('LO hf: body top margin reconstructed ≈2.54', Math.abs((hm?.top ?? 0) - 2.54) < 0.1, hm);
    check('LO hf: body bottom margin reconstructed ≈2.54', Math.abs((hm?.bottom ?? 0) - 2.54) < 0.1, hm);
    // The configured edge distances survive LibreOffice.
    check('LO hf: header distance ≈0.8cm', Math.abs((hfRes.headerDistanceCm ?? 0) - 0.8) < 0.1, hfRes.headerDistanceCm);
    check('LO hf: footer distance ≈1.6cm', Math.abs((hfRes.footerDistanceCm ?? 0) - 1.6) < 0.1, hfRes.footerDistanceCm);
  });

  it('survives a `soffice` re-save of the tab interval and a stop leader', { timeout: 180000 }, async () => {
    const tabDoc: N = { type: 'doc', content: [
      { type: 'paragraph', attrs: { tabStops: '6l.;12r_' }, content: [T('Kapitel\t1\tS. 3')] },
    ] };
    const bytes = await buildOdt(tabDoc, margins, 'portrait', undefined, undefined, 'A4', undefined, 1.27);
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/tab.odt`, bytes);
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/tabout ${RT}/tab.odt`, { stdio: 'pipe', timeout: 120000 });

    const res = importOdt(new Uint8Array(readFileSync(`${RT}/tabout/tab.odt`)));
    check('LO tab: no warnings', res.warnings.length === 0, res.warnings);
    check('LO tab: interval ≈1.27cm', Math.abs((res.tabIntervalCm ?? 0) - 1.27) < 0.01, res.tabIntervalCm);
    const stops = (res.content.content ?? [])[0]?.attrs?.tabStops;
    check('LO tab: stops + leaders survive', stops === '6l.;12r_', stops);
  });

  // LibreOffice draws none of the w14 effects but keeps them on a DOCX re-save, in runs
  // and in styles alike (probed with 26.2).
  it('keeps the w14 text effects through a `soffice` DOCX re-save', { timeout: 180000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const fx = {
      textOutline: { color: '#C00000', widthPt: 1.5 },
      textShadow: { color: '#000000', alpha: 0.4, dxPt: 2.12, dyPt: 2.12, blurPt: 4 },
      textGlow: { color: '#4472C4', alpha: 0.6, radiusPt: 5 },
      textFxRaw: [{ n: 'props3d', a: { extrusionH: '57150', contourW: '0', prstMaterial: 'warmMatte' } }],
    };
    const sheet = builtinStyleSheet();
    sheet.paragraph['Glow'] = { name: 'Glow', parent: 'Standard', next: 'Standard', para: {}, text: { textGlow: fx.textGlow } };
    const fxDoc: N = { type: 'doc', content: [
      P(null, T('effects', { type: 'textStyle', attrs: fx })),
      P({ styleName: 'Glow' }, T('styled')),
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/fx.docx`, await buildDocx(fxDoc, undefined, undefined, undefined, undefined, undefined, sheet));
    execSync(`soffice --headless --convert-to docx --outdir ${RT}/fxout ${RT}/fx.docx`, { stdio: 'pipe', timeout: 120000 });
    const res = importDocx(new Uint8Array(readFileSync(`${RT}/fxout/fx.docx`)));
    const attrs = res.content.content?.[0]?.content?.[0]?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};
    for (const k of Object.keys(fx) as (keyof typeof fx)[]) check(`LO docx: ${k} survives`, JSON.stringify(attrs[k]) === JSON.stringify(fx[k]), attrs[k]);
    check('LO docx: a style keeps its glow', JSON.stringify(res.styles.paragraph['Glow']?.text.textGlow) === JSON.stringify(fx.textGlow), res.styles.paragraph['Glow']);
  });

  // A style's underline kinds (shape, colour, thick, words only) and double strike, as
  // LibreOffice reads and writes them back in both formats.
  it('keeps a style\'s line kinds through a `soffice` re-save, both formats', { timeout: 240000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const kinds: Record<string, N> = {
      L1: { underline: { style: 'dotted', color: '#C00000', bold: true }, strike: { style: 'double' }, caps: 'smallCaps' },
      L2: { underline: { words: true } },
      L3: { underline: { style: 'wavy' } },
      // A child's plain lines replace its parent's whole line.
      L4: { underline: true, strike: true },
      L5: { caps: 'uppercase' },
    };
    const sheet = builtinStyleSheet();
    for (const [name, text] of Object.entries(kinds)) sheet.paragraph[name] = { name, parent: name === 'L4' ? 'L1' : 'Standard', next: null, para: {}, text };
    // A run's own kinds under a style drawing another line, the plain one included.
    const runKinds: N[] = [{ lineBold: true }, { lineStyle: 'dashed', lineBold: true, lineColor: '#0000FF' }, { lineWords: true }, {}];
    // The style's line with thick taken off and its case swapped (the dialog's thick and case
    // over a style), and small caps over a style's capitals.
    const cased: [string, N, string][] = [['L1', { lineStyle: 'dotted', lineColor: '#C00000' }, 'uppercase'], ['L5', null, 'smallCaps']];
    const doc: N = { type: 'doc', content: [...Object.keys(kinds).map((name) => P({ styleName: name }, T(`lined ${name}`))),
      ...cased.map(([styleName, line, caps]) => P({ styleName }, { type: 'text', text: `cased ${styleName}`,
        marks: [...(line ? [{ type: 'underline', attrs: line }] : []), { type: 'textStyle', attrs: { caps } }] })),
      P({ styleName: 'L3' }, ...runKinds.map((attrs, i) => ({ type: 'text', text: `run ${i} `, marks: [{ type: 'underline', attrs }] })))] };
    mkdirSync(RT, { recursive: true });
    for (const fmt of ['odt', 'docx'] as const) {
      const bytes = fmt === 'odt' ? await buildOdt(doc, undefined as N, 'portrait', undefined, undefined, undefined, sheet)
        : await buildDocx(doc, undefined, undefined, undefined, undefined, undefined, sheet);
      writeFileSync(`${RT}/lines.${fmt}`, bytes);
      execSync(`soffice --headless --convert-to ${fmt} --outdir ${RT}/linesout ${RT}/lines.${fmt}`, { stdio: 'pipe', timeout: 120000 });
      const back = new Uint8Array(readFileSync(`${RT}/linesout/lines.${fmt}`));
      const res: N = fmt === 'odt' ? importOdt(back) : importDocx(back);
      for (const [name, text] of Object.entries(kinds)) {
        // LibreOffice's DOCX export writes words only as a single line (probed 26.8).
        if (fmt === 'docx' && text.underline?.words) continue;
        // LibreOffice gives a DOCX w:u without w:color its parent's colour (the format: the text's).
        if (fmt === 'docx' && name === 'L4') continue;
        const got = resolveStyle(res.styles, name).text;
        check(`LO ${fmt}: ${name} keeps its lines`, JSON.stringify([got.underline, got.strike ?? null]) === JSON.stringify([text.underline, text.strike ?? null]), [got.underline, got.strike]);
      }
      for (const [styleName, line, caps] of cased) {
        const run = res.content.content.find((p: N) => p.content?.[0]?.text === `cased ${styleName}`)?.content?.[0];
        const u = run?.marks?.find((m: N) => m.type === 'underline')?.attrs;
        const got = [Object.fromEntries(Object.entries(u ?? {}).filter(([, v]) => v != null)), run?.marks?.find((m: N) => m.type === 'textStyle')?.attrs.caps];
        check(`LO ${fmt}: a run's own line and case over ${styleName}'s`, JSON.stringify(got) === JSON.stringify([line ?? {}, caps]), got);
      }
      const runs = res.content.content.at(-1).content.filter((c: N) => c.text.trim());
      runKinds.forEach((attrs, i) => {
        if (fmt === 'docx' && attrs.lineWords) return;
        const u = runs.find((c: N) => c.text.includes(`run ${i} `))?.marks?.find((m: N) => m.type === 'underline');
        const got = Object.fromEntries(Object.entries(u?.attrs ?? {}).filter(([, v]) => v != null).sort());
        check(`LO ${fmt}: run ${i} keeps its own line`, !!u && JSON.stringify(got) === JSON.stringify(Object.fromEntries(Object.entries(attrs).sort())), got);
      });
    }
  });

  // An empty paragraph's and an empty cell's mark (emptyMark.ts): font and size as the
  // block's, bold and colour as its markRun, through a re-save in its own format and the other.
  it('keeps the mark of an empty paragraph and cell through a `soffice` re-save, both formats', { timeout: 240000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const run = [{ type: 'textStyle', attrs: { color: '#FF0000' } }, { type: 'bold' }];
    const marked = P({ fontFamily: 'Arial', fontSize: '20pt', markRun: run });
    const cell = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [marked] }, { type: 'tableCell', content: [P(null, T('full'))] }] }] };
    const doc: N = { type: 'doc', content: [P(null, T('Before')), marked, cell, P(null, T('After')), P(null)] };
    mkdirSync(RT, { recursive: true });
    for (const [from, to] of [['odt', 'odt'], ['docx', 'docx'], ['odt', 'docx'], ['docx', 'odt']] as const) {
      const bytes = from === 'odt' ? await buildOdt(doc, undefined as N, 'portrait') : await buildDocx(doc);
      writeFileSync(`${RT}/mark-${from}.${from}`, bytes);
      execSync(`soffice --headless --convert-to ${to} --outdir ${RT}/markout-${from} ${RT}/mark-${from}.${from}`, { stdio: 'pipe', timeout: 120000 });
      const back = new Uint8Array(readFileSync(`${RT}/markout-${from}/mark-${from}.${to}`));
      const res: N = to === 'odt' ? importOdt(back) : importDocx(back);
      const blocks: N[] = [];
      const walk = (n: N) => { if (n.type === 'paragraph' || n.type === 'heading') blocks.push(n); n.content?.forEach(walk); };
      walk(res.content);
      const empties = blocks.filter((b) => !b.content?.length);
      const shown = (b: N) => [b.attrs?.fontFamily, b.attrs?.fontSize, b.attrs?.markRun];
      for (const [i, where] of [[0, 'paragraph'], [1, 'cell']] as const) {
        check(`LO ${from}→${to}: the empty ${where} keeps its mark`, JSON.stringify(shown(empties[i])) === JSON.stringify(['Arial', '20pt', run]), shown(empties[i]));
      }
      check(`LO ${from}→${to}: an empty paragraph without one stays without`, !empties.at(-1)?.attrs?.markRun && !empties.at(-1)?.attrs?.fontFamily, shown(empties.at(-1)));
    }
  });

  // Two lines in one, rotated and animated text, as LibreOffice maps them in both formats;
  // DOCX's kinds of animation come back as LibreOffice's one blinking.
  it('survives a `soffice` re-save of combined, rotated and animated runs, both formats', { timeout: 240000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const runs: Record<string, N> = {
      combined: { textCombine: 'square' }, bare: { textCombine: 'none' },
      turned: { textRotation: 90, textRotationFit: true }, upright: { textRotation: 90, textRotationFit: false },
      blinking: { textAnimation: 'blinkBackground' },
    };
    // A style's own, and a run of it switching them off.
    const sheet = builtinStyleSheet();
    sheet.paragraph['Paired'] = { name: 'Paired', parent: 'Standard', next: null, para: {}, text: { textCombine: 'round', textAnimation: 'blinkBackground', emphasis: 'circle above' } };
    // A character style's width, raise, box and highlight; two combined groups kept apart;
    // a run combining inside a style that rotates.
    sheet.character['Boxed'] = { name: 'Boxed', parent: null, next: null, para: {}, text: { textScale: 80, textPosition: 3, textBorder: '0.5pt solid #FF0000', highlight: '#FFFF00' } };
    sheet.paragraph['Rotated'] = { name: 'Rotated', parent: 'Standard', next: null, para: {}, text: { textRotation: 90, textRotationFit: false } };
    // A paragraph style's width and highlight, a run taking the box and highlight off, a
    // character style keeping its parent.
    sheet.paragraph['Widened'] = { name: 'Widened', parent: 'Standard', next: null, para: {}, text: { textScale: 120, highlight: '#CCFFCC' } };
    sheet.character['Child'] = { name: 'Child', parent: 'Boxed', next: null, para: {}, text: { bold: true } };
    // A style's lines, small caps and shadow, and a run taking them off.
    sheet.character['Loud'] = { name: 'Loud', parent: null, next: null, para: {}, text: { underline: true, strike: true, caps: 'smallCaps', shadow: true } };
    const eaDoc: N = { type: 'doc', content: [...Object.entries(runs).map(([t, attrs]) => P(null, T('x '), T(t, { type: 'textStyle', attrs }))),
      P(null, T('boxed', { type: 'charStyle', attrs: { name: 'Boxed' } })),
      P(null, T('unboxed', { type: 'charStyle', attrs: { name: 'Boxed' } }, { type: 'textStyle', attrs: { textBorder: 'none' } }, { type: 'highlight', attrs: { color: 'transparent' } })),
      P(null, T('child', { type: 'charStyle', attrs: { name: 'Child' } })),
      P(null, T('quiet', { type: 'charStyle', attrs: { name: 'Loud' } }, { type: 'textStyle', attrs: { noUnderline: true, noStrike: true, caps: false, shadow: false } })),
      P({ styleName: 'Widened' }, T('widened')),
      P(null, T('ab', { type: 'textStyle', attrs: { textCombine: 'round', textCombineId: 3 } }), T('cd', { type: 'textStyle', attrs: { textCombine: 'round', textCombineId: 4 } })),
      P({ styleName: 'Rotated' }, T('both', { type: 'textStyle', attrs: { textCombine: 'round' } })),
      P({ styleName: 'Paired' }, T('styled'), T(' off', { type: 'textStyle', attrs: { textCombine: false, textAnimation: 'none', emphasis: false } }))] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/ea.odt`, await buildOdt(eaDoc, undefined as N, 'portrait', undefined, undefined, undefined, sheet));
    writeFileSync(`${RT}/ea.docx`, await buildDocx(eaDoc, undefined, undefined, undefined, undefined, undefined, sheet));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/eaout ${RT}/ea.odt`, { stdio: 'pipe', timeout: 120000 });
    execSync(`soffice --headless --convert-to docx --outdir ${RT}/eaout ${RT}/ea.docx`, { stdio: 'pipe', timeout: 120000 });
    for (const [fmt, res] of [['odt', importOdt(new Uint8Array(readFileSync(`${RT}/eaout/ea.odt`)))], ['docx', importDocx(new Uint8Array(readFileSync(`${RT}/eaout/ea.docx`)))]] as const) {
      const json = JSON.stringify(res.content);
      for (const [t, attrs] of Object.entries(runs)) {
        const got = (res.content.content ?? []).flatMap((p: N) => p.content ?? []).find((n: N) => n.text === t)?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};
        check(`LO ${fmt}: ${t} survives`, Object.entries(attrs).every(([k, v]) => got[k] === v), got, json.length);
      }
      const blocks = res.content.content as N[];
      const boxed = blocks.find((b) => b.content?.[0]?.text === 'boxed')?.content?.[0];
      const boxStyle = resolveStyle(res.styles, boxed?.marks?.find((m: N) => m.type === 'charStyle')?.attrs?.name, 'character').text;
      // LibreOffice writes a character style's raise to DOCX as w:vertAlign superscript and
      // its 0.5pt box to ODF as 0.51pt (probed 26.2).
      check(`LO ${fmt}: a character style keeps width, raise, box and highlight`, boxStyle.textScale === 80 && (fmt === 'docx' || boxStyle.textPosition === 3)
        && /^0\.5\d?pt solid #FF0000$/.test(boxStyle.textBorder ?? '') && boxStyle.highlight === '#FFFF00', boxStyle);
      check(`LO ${fmt}: its run carries none of them`, !boxed?.marks?.some((m: N) => m.type === 'highlight' || (m.type === 'textStyle' && (m.attrs.textScale != null || m.attrs.textPosition != null || m.attrs.textBorder))), boxed);
      const first = (t: string) => blocks.find((b) => b.content?.[0]?.text === t);
      const unboxed = first('unboxed')?.content?.[0];
      const offOwn = unboxed?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};
      check(`LO ${fmt}: a run keeps its style's box and highlight off`, offOwn.textBorder === 'none'
        && unboxed?.marks?.find((m: N) => m.type === 'highlight')?.attrs?.color === 'transparent', unboxed);
      const quiet = first('quiet')?.content?.[0];
      const quietOwn = quiet?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};
      check(`LO ${fmt}: a run keeps its style's lines, caps and shadow off`, quietOwn.noUnderline === true && quietOwn.noStrike === true
        && quietOwn.caps === false && quietOwn.shadow === false && !quiet?.marks?.some((m: N) => m.type === 'underline' || m.type === 'strike'), quiet);
      const childName = first('child')?.content?.[0]?.marks?.find((m: N) => m.type === 'charStyle')?.attrs?.name;
      const child = resolveStyle(res.styles, childName, 'character').text;
      check(`LO ${fmt}: a character style keeps its parent's box`, child.bold === true && child.highlight === '#FFFF00' && child.textScale === 80, child);
      const widened = first('widened');
      const wideText = resolveStyle(res.styles, widened?.attrs?.styleName).text;
      const wideOwn = widened?.content?.[0]?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};
      check(`LO ${fmt}: a paragraph style keeps width and highlight`, wideText.textScale === 120 && wideText.highlight === '#CCFFCC'
        && wideOwn.textScale == null && !widened?.content?.[0]?.marks?.some((m: N) => m.type === 'highlight'), { wideText, wideOwn });
      const groups = blocks.find((b) => b.content?.[0]?.text === 'ab')?.content?.map((n: N) => n.marks?.find((m: N) => m.type === 'textStyle')?.attrs?.textCombineId);
      // LibreOffice's DOCX export writes no w:id and joins adjacent combined runs (probed 26.2).
      check(`LO ${fmt}: two combined groups stay apart`, fmt === 'docx' || (groups?.length === 2 && groups[0] !== groups[1]), groups);
      const both = blocks.find((b) => b.content?.[0]?.text === 'both');
      const bothOwn = both?.content?.[0]?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};
      const bothRot = bothOwn.textRotation ?? resolveStyle(res.styles, both?.attrs?.styleName).text.textRotation;
      check(`LO ${fmt}: a run combining in a rotated style stays rotated`, bothOwn.textCombine === 'round' && bothRot === 90, both);
      const last = res.content.content?.at(-1) as N;
      const style = resolveStyle(res.styles, last?.attrs?.styleName);
      check(`LO ${fmt}: a style keeps its two lines, blinking and emphasis`, style.text.textCombine === 'round' && style.text.textAnimation === 'blinkBackground' && style.text.emphasis === 'circle above', style.text);
      const own = (i: number) => last?.content?.[i]?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};
      check(`LO ${fmt}: its run adds nothing`, own(0).textCombine == null && own(0).textAnimation == null && own(0).emphasis == null, last?.content);
      // LibreOffice writes no w:eastAsianLayout for a run switching two lines off (probed 26.2).
      check(`LO ${fmt}: a run switches them off`, (fmt === 'docx' || own(1).textCombine === false) && own(1).textAnimation === 'none' && own(1).emphasis === false, last?.content);
    }
  });

  // Each half of the western/asian pair keeps its own slot through LibreOffice, in both
  // formats; a run naming only its western font gains no asian one on the way.
  it('survives a `soffice` re-save of the western/asian font pair', { timeout: 180000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const style = (attrs: N) => ({ type: 'textStyle', attrs });
    const pairDoc: N = { type: 'doc', content: [
      { type: 'paragraph', attrs: {}, content: [T('Word 与中文', style({ fontFamily: 'Arial', fontFamilyAsian: 'SimHei' }))] },
      { type: 'paragraph', attrs: {}, content: [T('只有中文字体', style({ fontFamilyAsian: 'KaiTi' }))] },
      { type: 'paragraph', attrs: {}, content: [T('Western 西方', style({ fontFamily: 'Arial' }))] },
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/pair.odt`, await buildOdt(pairDoc));
    writeFileSync(`${RT}/pair.docx`, await buildDocx(pairDoc));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/pairout ${RT}/pair.odt`, { stdio: 'pipe', timeout: 120000 });
    execSync(`soffice --headless --convert-to docx --outdir ${RT}/pairout ${RT}/pair.docx`, { stdio: 'pipe', timeout: 120000 });
    const fonts = (doc: N) => (doc.content ?? []).map((b: N) => {
      const a = b.content?.[0]?.marks?.find((m: N) => m.type === 'textStyle')?.attrs ?? {};
      return [a.fontFamily ?? null, a.fontFamilyAsian ?? null];
    });
    const expected = [['Arial', 'SimHei'], [null, 'KaiTi'], ['Arial', null]];
    const odt = importOdt(new Uint8Array(readFileSync(`${RT}/pairout/pair.odt`)));
    check('LO pair: ODT keeps both halves', JSON.stringify(fonts(odt.content)) === JSON.stringify(expected), fonts(odt.content));
    const docx = importDocx(new Uint8Array(readFileSync(`${RT}/pairout/pair.docx`)));
    check('LO pair: DOCX keeps both halves', JSON.stringify(fonts(docx.content)) === JSON.stringify(expected), fonts(docx.content));
  });

  // A Chinese document written with its asian default alone comes back from LibreOffice
  // carrying LibreOffice's western default too, and still reads as Chinese; a run keeps
  // both of its languages.
  it('survives a `soffice` re-save of the western/asian language pair', { timeout: 180000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const ZH = { language: 'zh', country: 'CN' };
    const langDoc: N = { type: 'doc', content: [
      { type: 'paragraph', attrs: {}, content: [T('这是一个中文文档。')] },
      { type: 'paragraph', attrs: {}, content: [T('word 漢字', { type: 'textStyle', attrs: { lang: 'en-GB', langAsian: 'ja-JP' } })] },
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/langpair.odt`, await buildOdt(langDoc, undefined, undefined, undefined, ZH));
    writeFileSync(`${RT}/langpair.docx`, await buildDocx(langDoc, undefined, undefined, undefined, ZH));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/langpairout ${RT}/langpair.odt`, { stdio: 'pipe', timeout: 120000 });
    execSync(`soffice --headless --convert-to docx --outdir ${RT}/langpairout ${RT}/langpair.docx`, { stdio: 'pipe', timeout: 120000 });
    for (const [kind, res] of [
      ['ODT', importOdt(new Uint8Array(readFileSync(`${RT}/langpairout/langpair.odt`)))],
      ['DOCX', importDocx(new Uint8Array(readFileSync(`${RT}/langpairout/langpair.docx`)))],
    ] as const) {
      check(`LO language pair: ${kind} reads as Chinese`, res.language === 'zh-CN', [res.language, res.languageOther]);
      // LibreOffice lifts a run spanning its paragraph onto the paragraph.
      const block = (res.content.content ?? [])[1];
      const a = { ...block?.attrs, ...block?.content?.[0]?.marks?.find((m: N) => m.type === 'textStyle')?.attrs };
      check(`LO language pair: ${kind} keeps both`, a.lang === 'en-GB' && a.langAsian === 'ja-JP', a);
    }
  });

  // Needs the libreoffice-math package: without it LibreOffice silently drops every
  // formula object on load, so this leg reports zero formulas instead of failing loudly.
  it('survives a `soffice` re-save of embedded formula objects', { timeout: 180000 }, async () => {
    const F = (latex: string, display: boolean): N => ({ type: 'formula', attrs: { latex, display } });
    const inline = '\\phi _{ref}=\\frac{a+1}{2\\pi }';
    const block = '\\sum_{i=1}^{n} \\sqrt{x_{i}^{2}+1}=\\left(\\frac{\\alpha }{\\beta }\\right)';
    // Each construct the LaTeX subset offers, read back from LibreOffice's own MathML.
    const constructs = ['\\binom{n}{k}', '\\underline{x+y}', '\\overline{AB}', '\\hat{x}', '\\widehat{xyz}',
      '\\tilde{a}', '\\bar{x}', '\\vec{v}', '\\dot{x}', '\\ddot{x}', '\\check{x}', '\\breve{x}', '\\acute{x}',
      '\\grave{x}', '\\sin x', '\\sin ^{2}x+\\cos ^{2}x=1', 'a\\log b', '\\lim_{n} a_{n}', '\\mathbb{R}^{n}',
      '\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}', '\\begin{cases}a & b \\\\ c & d\\end{cases}', '\\bigcup_{i=1}^{n} A_{i}',
      '\\int_{0}^{1} x', 'a-b*c', 'C(b)=[0,1)', '\\left\\{a\\right\\}', '\\left|x\\right|', '\\sqrt[3]{x}', '\\alpha \\le \\beta ',
      '\\genfrac{}{}{0pt}{}{a}{b}', '\\widetilde{ab}', '\\dddot{x}', '\\mathring{A}', '\\sin \\left(x\\right)',
      '\\mathcal{L}+\\mathfrak{g}', '\\mathbf{v}\\cdot \\mathbf{w}', 'A\\Longrightarrow B', '{}_{92}^{238}U', 'x\\text{a^b c}y',
      '\\int\\limits_{0}^{1} x', '\\sum\\nolimits_{i} x', '\\textcolor{red}{a+b}', 'a\\textcolor[HTML]{1E90FF}{x}',
      '\\overset{b}{a}', '\\underset{i}{\\overset{n}{x+y}}', '\\Gamma +\\varGamma ', '\\boldsymbol{a}', '\\widehat{ab}',
      '\\begin{matrix}a=1 \\\\ \\frac{b}{c}\\end{matrix}', '\\overbrace{a+b}^{n}', '\\underbrace{x}_{i}', '\\phantom{a}+b',
      '\\sout{acb}', 'b{\\tiny a}', 'b{\\mathsize{16pt} a}', '{\\Large x}', '\\overbrace{\\frac{a}{b}}^{n}', '\\mathit{pdf}(x)', '\\int_{0}^{1} x',
      '\\begin{array}{rl}a+b & c \\\\ \\multicolumn{1}{c}{d} & e\\end{array}', '\\operatorname{Op}\\limits_{0}^{1} a',
      '\\langle a\\rangle +\\lceil b\\rceil ', '\\left\\llbracket a\\right\\rrbracket ', '\\left\\{a\\right.', 'a\\mid b\\parallel c', 'NH_{4}^{+}'];
    const scaled = 'x(\\frac{a}{b}){\\mathsize{16pt} c}';
    const doc: N = { type: 'doc', content: [
      P(null, T('Inline: '), { type: 'formula', attrs: { latex: inline, display: false, fonts: { variables: 'Liberation Sans', numbers: 'Liberation Mono', size: 11, italic: { variables: false }, bold: { numbers: true } } } }, T(' im Text.')),
      P(null, F(block, true)),
      ...constructs.map((src) => P(null, T('F: '), F(src, false))),
      // An 11pt object that scales all brackets: its size in points is against that base.
      P(null, T('S: '), { type: 'formula', attrs: { latex: scaled, display: false, fonts: { size: 11, scaleAll: true } } }),
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/math.odt`, await buildOdt(doc, margins, 'portrait'));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/mathout ${RT}/math.odt`, { stdio: 'pipe', timeout: 120000 });
    const resaved = new Uint8Array(readFileSync(`${RT}/mathout/math.odt`));

    // LibreOffice keeps them as real formula sub-documents (it adds its own settings.xml).
    const names = Object.keys(unzipSync(resaved)).filter((p) => /content\.xml$/.test(p) && p !== 'content.xml');
    check('LO math: every object survives as a sub-document', names.length === 3 + constructs.length, names);

    const res = importOdt(resaved);
    check('LO math: no warnings', res.warnings.length === 0, res.warnings);
    const found: N[] = [];
    (function walk(n: N) { if (n.type === 'formula') found.push(n); for (const c of n.content ?? []) walk(c); })(res.content);
    check('LO math: every formula comes back', found.length === 3 + constructs.length, found.length);
    const lost = constructs.filter((src, i) => found[2 + i]?.attrs?.latex !== src)
      .map((src) => `${src} → ${found[2 + constructs.indexOf(src)]?.attrs?.latex}`);
    check('LO math: every construct survives', lost.length === 0, lost);
    // Where LibreOffice rewrote the object (our LaTeX gone), it is spaced as LibreOffice draws it.
    check('LO math: a rewritten formula is spaced as LibreOffice draws it', found.some((f) => f.attrs?.spacing === 'lo'), found.map((f) => f.attrs?.spacing));
    check('LO math: inline source survives', found[0]?.attrs?.latex === inline, found[0]?.attrs?.latex);
    // The object's own fonts, base size and italic/bold switches ride its settings.xml; one left at the defaults stays unnamed.
    check('LO math: an object\'s fonts survive', JSON.stringify(found[0]?.attrs?.fonts) === '{"variables":"Liberation Sans","numbers":"Liberation Mono","size":11,"italic":{"variables":false},"bold":{"numbers":true}}' && !found[1]?.attrs?.fonts, found.slice(0, 2).map((f) => f.attrs?.fonts));
    // Its plain pair goes out as StarMath's own, which LibreOffice scales (written back as it came),
    // and LibreOffice keeps the object's settings (it ignores them without the ooo namespace).
    const last = found[2 + constructs.length]?.attrs;
    check('LO math: a size against an 11pt base and plain brackets that scale survive', last?.latex === scaled
      && last?.fonts?.size === 11 && last?.fonts?.scaleAll === true, last);
    check('LO math: display source survives', found[1]?.attrs?.latex === block, found[1]?.attrs?.latex);
    // LibreOffice writes display="block" on every formula it re-saves, so the flag is
    // read off the paragraph instead — an inline formula must not come back displayed.
    check('LO math: inline stays inline, display stays display',
      found[0]?.attrs?.display === false && found[1]?.attrs?.display === true,
      found.map((f) => f.attrs?.display));

    // The same constructs through LibreOffice's OMML reader and writer.
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    writeFileSync(`${RT}/math.docx`, await buildDocx(doc));
    execSync(`soffice --headless --convert-to docx --outdir ${RT}/mathout ${RT}/math.docx`, { stdio: 'pipe', timeout: 120000 });
    const viaDocx: N[] = [];
    (function walk(n: N) { if (n.type === 'formula') viaDocx.push(n); for (const c of n.content ?? []) walk(c); })(importDocx(new Uint8Array(readFileSync(`${RT}/mathout/math.docx`))).content);
    // LibreOffice's own OMML writer turns a bar accent into a bar and drops a ⋃ sign, sets
    // csub/csup on the last token only, drops a phantom (OMML has no size switch);
    // it also writes text letter by letter, only the signs marked as text, and neither
    // where an operator's limits stand (m:limLoc) nor a run's colour.
    const loLossy: Record<string, string> = { '\\bar{x}': '\\overline{x}', '\\bigcup_{i=1}^{n} A_{i}': 'i=1nA_{i}', 'x\\text{a^b c}y': 'xa\\^b\\,cy',
      '\\int\\limits_{0}^{1} x': '\\int_{0}^{1} x', '\\sum\\nolimits_{i} x': '\\sum_{i} x', '\\textcolor{red}{a+b}': 'a+b', 'a\\textcolor[HTML]{1E90FF}{x}': 'ax',
      '\\underset{i}{\\overset{n}{x+y}}': 'x+\\underset{i}{\\overset{n}{y}}', '\\phantom{a}+b': '+b', 'b{\\tiny a}': 'ba', 'b{\\mathsize{16pt} a}': 'ba', '{\\Large x}': 'x', '\\mathit{pdf}(x)': 'pdf(x)',
      // `divides` as a plain bar.
      'a\\mid b\\parallel c': 'a|b\\parallel c',
      // Its column alignment (m:mcJc) too; a word operator comes back as letters under and over its limits.
      '\\begin{array}{rl}a+b & c \\\\ \\multicolumn{1}{c}{d} & e\\end{array}': '\\begin{matrix}a+b & c \\\\ d & e\\end{matrix}',
      '\\operatorname{Op}\\limits_{0}^{1} a': '\\underset{0}{\\overset{1}{Op}}a' };
    const lostDocx = constructs.map((src, i) => [src, viaDocx[2 + i]?.attrs?.latex]).filter(([src, got]) => src !== got && loLossy[src] !== got).map(([a, b]) => `${a} → ${b}`);
    check('LO math: every construct survives DOCX', viaDocx.length === found.length && lostDocx.length === 0, lostDocx);
  });

  // LibreOffice calculates every cell on its own, so the text written beside a formula is a dash.
  it('calculates table formulas in the document\'s language', { timeout: 300000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const formulas: [string, number][] = [
      ['A1*0.19', 0.95], ['ROUND(A1*0.19,1)', 1], ['ROUND(A1*0.5,1)', 2.5], ['-A1*0.5', -2.5], ['1250.5+A1', 1255.5], ['SUM(A1:A2)', 12],
      ['SUM(A1,A2*0.5)', 8.5], ['SUM(A1:A2)*0.5+1', 7], ['ABS(A4)+A1', 9], ['MIN(A1*2,A2)', 7],
      ['ROUND(SUM(A1:A2)/7,2)+1', 2.71], ['A2-(A1+1)*0.5', 4], ['A1*19%', 0.95],
    ];
    // Only ODT: from a DOCX LibreOffice takes these otherwise than Word, and a bare number
    // (A3) in the program's language.
    const odtOnly: [string, number][] = [['A3*2', 2469], ['AVERAGE(A1:A2)+1', 7], ['MOD(A1+A2,5)', 2], ['MAX(SUM(A1:A2),A1)', 12], ['A1%*2', 0.1]];
    const langs = { de: ['de', 'DE'], en: ['en', 'US'], ch: ['de', 'CH'], fr: ['fr', 'FR'] };
    const cell = (text: string, formula: string | null = null): N => ({ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null, formula }, content: [P(null, T(text))] });
    mkdirSync(RT, { recursive: true });
    const files: string[] = [];
    for (const [key, [language, country]] of Object.entries(langs)) for (const fmt of ['odt', 'docx'] as const) {
      const values = [5, 7, new Intl.NumberFormat(`${language}-${country}`).format(1234.5), -4];
      const rows = [...formulas, ...(fmt === 'odt' ? odtOnly : [])];
      const doc: N = { type: 'doc', content: [{ type: 'table', content: rows.map(([f], i) => ({ type: 'tableRow', content: [
        cell(String(values[i] ?? 'x')), cell(`F${i}:`), cell('-', f)] })) }] };
      const lang = { language, country };
      let bytes = await (fmt === 'odt' ? buildOdt : buildDocx)(doc, margins, 'portrait', undefined, lang);
      const formulasOf = (n: N): string[] => [...(n.attrs?.formula ? [n.attrs.formula] : []), ...(n.content ?? []).flatMap(formulasOf)];
      const once = (fmt === 'odt' ? importOdt : importDocx)(bytes);
      if (fmt === 'docx') check(`${key} ${fmt}: the formulas come back`, formulasOf(once.content).join() === rows.map(([f]) => f).join(), formulasOf(once.content));
      bytes = await (fmt === 'odt' ? buildOdt : buildDocx)(once.content as N, margins, 'portrait', undefined, lang);
      files.push(`${RT}/sum-${key}-${fmt}.${fmt}`);
      writeFileSync(files.at(-1)!, bytes);
    }
    execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', `${RT}/sumout`, ...files], { stdio: 'pipe', timeout: 240000 });
    for (const file of files) {
      const text = execFileSync('pdftotext', ['-layout', file.replace(RT, `${RT}/sumout`).replace(/\w+$/, 'pdf'), '-'], { encoding: 'utf8' });
      const rows = [...formulas, ...(file.endsWith('odt') ? odtOnly : [])];
      const got = rows.map((_, i) => new RegExp(`F${i}:[ ]+(.*)`).exec(text)?.[1].trim());
      const wrong = rows.map(([f, want], i) => [f, got[i], want] as const).filter(([, g, want]) => Number((g ?? '?').replace(',', '.')) !== want);
      check(`LO formulas in ${file.replace(/.*sum-/, '')}`, !wrong.length, wrong);
    }
  });

  it('survives a `soffice` re-save of bookmarks and cross-references', { timeout: 180000 }, async () => {
    const doc: N = { type: 'doc', content: [
      P(null, T('Figure '), T('Figure 1', { type: 'bookmark', attrs: { name: 'Fig1' } }), T(' – a caption')),
      P(null,
        T('See '), { type: 'crossRef', attrs: { name: 'Fig1', format: 'text', text: 'Figure 1' } },
        T(' on page '), { type: 'crossRef', attrs: { name: 'Fig1', format: 'page', text: '1' } },
        T(' or '), T('jump', { type: 'link', attrs: { href: '#Fig1' } }), T('.'),
      ),
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/bm.odt`, await buildOdt(doc, margins, 'portrait'));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/bmout ${RT}/bm.odt`, { stdio: 'pipe', timeout: 120000 });
    const resaved = new Uint8Array(readFileSync(`${RT}/bmout/bm.odt`));
    const xml = strFromU8(unzipSync(resaved)['content.xml']);

    check('LO bookmarks: the range survives', xml.includes('text:bookmark-start text:name="Fig1"') && xml.includes('text:bookmark-end text:name="Fig1"'));
    check('LO bookmarks: both references stay fields', (xml.match(/<text:bookmark-ref/g) ?? []).length === 2, xml.match(/<text:bookmark-ref[^>]*>/g));

    const res = importOdt(resaved);
    const marked: N[] = [];
    const refs: N[] = [];
    (function walk(n: N) {
      if (n.type === 'crossRef') refs.push(n);
      if ((n.marks ?? []).some((m: N) => m.type === 'bookmark')) marked.push(n);
      for (const c of n.content ?? []) walk(c);
    })(res.content);
    check('LO bookmarks: the mark comes back on its text', marked[0]?.text === 'Figure 1', marked.map((m) => m.text));
    check('LO bookmarks: both references come back',
      refs.map((r) => `${r.attrs.name}/${r.attrs.format}`).join(',') === 'Fig1/text,Fig1/page',
      refs.map((r) => r.attrs));
    // LibreOffice re-evaluates the fields on load, so the shown values are its own.
    check('LO bookmarks: the text reference resolves to the caption', refs[0]?.attrs?.text === 'Figure 1', refs[0]?.attrs?.text);
  });

  it('survives a `soffice` re-save of every cross-reference kind', { timeout: 180000 }, async () => {
    // A caption and a note have a field of their own in ODF, and a chapter number is a
    // reference format rather than text — LibreOffice has to keep all three live.
    const sheet = builtinStyleSheet();
    sheet.outline = [1, 2, 3].map(() => ({ ...DEFAULT_OUTLINE_LEVEL, format: '1' as const, displayLevels: 3 }));
    const cap = { type: 'bookmark', attrs: { name: 'Cap1' } };
    const doc: N = { type: 'doc', content: [
      { type: 'heading', attrs: { level: 1 }, content: [T('Chapter one', { type: 'bookmark', attrs: { name: 'Head1' } })] },
      P({ styleName: 'Caption' }, T('Figure ', cap),
        { type: 'sequenceField', attrs: { category: 'figure', name: 'Figure', format: '1', number: 1 }, marks: [cap] },
        T(': a picture')),
      P(null, T('Body'), { type: 'noteRef', attrs: { id: 'a', kind: 'footnote', text: '1' } }, T('.')),
      // A bookmark over a caption's label and number: its text reference shows both.
      P(null, { type: 'crossRef', attrs: { name: 'Cap1', format: 'text', text: 'Figure 1' } }),
      P(null,
        { type: 'crossRef', attrs: { name: 'Head1', format: 'number-all-superior', text: '1' } },
        T(' / '), { type: 'crossRef', attrs: { name: 'Head1', format: 'direction', text: 'above' } },
        T(' / '), { type: 'crossRef', attrs: { name: 'Cap1', format: 'category-and-value', kind: 'sequence', text: 'Figure 1' } },
        T(' / '), { type: 'crossRef', attrs: { name: 'a', format: 'text', kind: 'note', text: '1' } },
      ),
      { type: 'noteSection', content: [
        { type: 'note', attrs: { id: 'a', kind: 'footnote', label: null, text: '1' }, content: [T('The note.')] },
      ] },
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/xr.odt`, await buildOdt(doc, margins, 'portrait', undefined, null, 'A4', sheet));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/xrout ${RT}/xr.odt`, { stdio: 'pipe', timeout: 120000 });
    const resaved = new Uint8Array(readFileSync(`${RT}/xrout/xr.odt`));
    const xml = strFromU8(unzipSync(resaved)['content.xml']);

    check('LO references: the caption keeps its own sequence field', /<text:sequence-ref[^>]*category-and-value/.test(xml), xml.match(/<text:sequence-ref[^>]*>/g));
    check('LO references: the counter keeps the file\'s own name', /<text:sequence [^>]*text:name="Figure"/.test(xml), xml.match(/<text:sequence [^>]*>/g));
    check('LO references: the note keeps its own note field', /<text:note-ref[^>]*note-class="footnote"/.test(xml), xml.match(/<text:note-ref[^>]*>/g));
    check('LO references: the chapter number and the direction stay bookmark fields',
      (xml.match(/<text:bookmark-ref/g) ?? []).length === 3, xml.match(/<text:bookmark-ref[^>]*>/g));

    const refs: N[] = [];
    (function walk(n: N) {
      if (n.type === 'crossRef') refs.push(n);
      for (const c of n.content ?? []) walk(c);
    })(importOdt(resaved).content);
    check('LO references: all four come back as fields',
      refs.map((r) => `${r.attrs.kind ?? 'bookmark'}/${r.attrs.format}`).join(',')
        === 'bookmark/text,bookmark/number-all-superior,bookmark/direction,sequence/category-and-value,note/text',
      refs.map((r) => r.attrs));
    // LibreOffice re-evaluates every field on load, so the shown values are its own.
    check('LO references: it resolves the bookmark, the chapter number, the caption and the note',
      refs[0]?.attrs?.text === 'Figure 1' && refs[1]?.attrs?.text === '1' && refs[3]?.attrs?.text === 'Figure 1' && refs[4]?.attrs?.text === '1',
      refs.map((r) => r.attrs?.text));

    // DOCX: Word's REF shows what its bookmark covers, so the caption reference still reads "Figure 1".
    writeFileSync(`${RT}/xr.docx`, await (await import('../src/lib/export/docx')).buildDocx(doc, margins, 'portrait', undefined, undefined, 'A4', sheet));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/xrdout ${RT}/xr.docx`, { stdio: 'pipe', timeout: 120000 });
    const viaDocx = new Uint8Array(readFileSync(`${RT}/xrdout/xr.odt`));
    const shownRefs = [...strFromU8(unzipSync(viaDocx)['content.xml']).matchAll(/<text:(?:bookmark|sequence)-ref\b[^>]*>([^<]*)</g)].map((m) => m[1]);
    check('LO references (DOCX): the bookmark and the caption read label and number',
      shownRefs.filter((t) => t === 'Figure 1').length === 2, shownRefs);
  });

  it('survives a `soffice` re-save of footnotes and endnotes', { timeout: 180000 }, async () => {
    const doc: N = { type: 'doc', content: [
      P(null, T('Body one'), { type: 'noteRef', attrs: { id: 'a', kind: 'footnote', text: '1' } }, T(' and on.')),
      P(null, T('Body two'), { type: 'noteRef', attrs: { id: 'b', kind: 'endnote', text: 'i' } }, T(' ends.')),
      { type: 'noteSection', content: [
        { type: 'note', attrs: { id: 'a', kind: 'footnote', label: null, text: '1' },
          content: [T('The footnote, with '), T('bold', { type: 'bold' }), T(' inside.')] },
        { type: 'note', attrs: { id: 'b', kind: 'endnote', label: null, text: 'i' },
          content: [T('The endnote.')] },
      ] },
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/note.odt`, await buildOdt(doc, margins, 'portrait'));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/noteout ${RT}/note.odt`, { stdio: 'pipe', timeout: 120000 });
    const resaved = new Uint8Array(readFileSync(`${RT}/noteout/note.odt`));
    const files = unzipSync(resaved);
    const xml = strFromU8(files['content.xml']);

    // LibreOffice drops a note it cannot parse, so surviving its re-save is the proof
    // that the anchor, the citation and the body are where the format wants them.
    check('LO notes: both classes survive', /text:note-class="footnote"/.test(xml) && /text:note-class="endnote"/.test(xml), xml.match(/<text:note [^>]*>/g));
    check('LO notes: the body keeps the Footnote style', /<text:note-body><text:p text:style-name="Footnote"/.test(xml), xml.match(/<text:note-body>[\s\S]{0,60}/g));
    const styles = strFromU8(files['styles.xml']);
    check('LO notes: it keeps our numbering configuration', /text:note-class="endnote"[^>]*style:num-format="i"/.test(styles), styles.match(/<text:notes-configuration[^>]*>/g));

    const res = importOdt(resaved);
    const refs: N[] = [];
    (function walk(n: N) { if (n.type === 'noteRef') refs.push(n); for (const c of n.content ?? []) walk(c); })(res.content);
    const section = (res.content.content ?? []).find((n: N) => n.type === 'noteSection');
    check('LO notes: both anchors come back', refs.length === 2, refs.map((r) => r.attrs));
    check('LO notes: their classes survive', refs.map((r) => r.attrs.kind).join(',') === 'footnote,endnote', refs.map((r) => r.attrs.kind));
    check('LO notes: each anchor still points at its own note', refs[0]?.attrs?.id === section?.content?.[0]?.attrs?.id, [refs.map((r) => r.attrs.id), section?.content?.map((n: N) => n.attrs.id)]);
    check('LO notes: the note text comes back', JSON.stringify(section).includes('The footnote, with'), JSON.stringify(section)?.slice(0, 200));
    check('LO notes: bold inside the note survives', JSON.stringify(section).includes('"bold"'), JSON.stringify(section)?.slice(0, 300));
  });

  it('keeps a column or page break inside columns, in a paragraph, a list item and a heading, through a `soffice` re-save, both formats', { timeout: 240000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const doc: N = { type: 'doc', content: [
      P(null, T('before')),
      { type: 'columns', attrs: { count: 2 }, content: [
        P(null, T('left one')),
        P({ breakBefore: 'column' }, T('right para')),
        { type: 'bulletList', content: [LI(P(null, T('item a'))), LI(P({ breakBefore: 'column' }, T('item b'))), LI(P(null, T('item c')))] },
        { type: 'orderedList', content: [LI(P(null, T('num a'))), LI(P({ breakBefore: 'column' }, T('num b')))] },
        { type: 'heading', attrs: { level: 2, breakBefore: 'column' }, content: [T('right head')] },
        P({ breakBefore: 'page' }, T('next page')),
        { type: 'heading', attrs: { level: 2, breakBefore: 'page' }, content: [T('page head')] },
      ] },
      P(null, T('after')),
    ] };
    // Every textblock's text with its break, in document order; inside columns or not.
    const breaks = (n: N, inCols = false, out: string[] = []): string[] => {
      if (n.type === 'paragraph' || n.type === 'heading') {
        const text = (n.content ?? []).map((c: N) => c.text ?? '').join('');
        if (text) out.push(`${text}${n.attrs?.breakBefore ? `|${n.attrs.breakBefore}` : ''}${inCols ? '' : '|out'}`);
      }
      for (const c of n.content ?? []) breaks(c, inCols || n.type === 'columns', out);
      return out;
    };
    const want = breaks(doc);
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/colbr.odt`, await buildOdt(doc, margins, 'portrait'));
    writeFileSync(`${RT}/colbr.docx`, await buildDocx(doc));
    for (const ext of ['odt', 'docx']) {
      execSync(`soffice --headless --convert-to ${ext} --outdir ${RT}/colbrout ${RT}/colbr.${ext}`, { stdio: 'pipe', timeout: 120000 });
      const bytes = new Uint8Array(readFileSync(`${RT}/colbrout/colbr.${ext}`));
      const res = ext === 'odt' ? importOdt(bytes) : importDocx(bytes);
      check(`LO ${ext}: every break stays on its block inside the columns`, JSON.stringify(breaks(res.content)) === JSON.stringify(want), breaks(res.content));
    }
  });

  it('survives a `soffice` re-save of a bibliography', { timeout: 180000 }, async () => {
    const cite = (identifier: string, type: string, fields: Record<string, string>): N =>
      ({ type: 'bibliographyEntry', attrs: { identifier, type, fields, text: '' } });
    const KAF = { author: 'Kafka, Franz', title: 'Der Process', year: '1925', publisher: 'Kurt Wolff' };
    const MEY = { author: 'Meyer, Anna', title: 'Zur Sache', year: '1999', journal: 'Zeitschrift' };
    const doc: N = { type: 'doc', content: [
      P(null, T('Ein Satz mit Beleg '), cite('KAF01', 'book', KAF), T('.')),
      P(null, T('Und noch einer '), cite('MEY99', 'article', MEY), T(', wieder '), cite('KAF01', 'book', KAF), T('.')),
      { type: 'tableOfContents', attrs: { index: 'bibliography', title: 'Literaturverzeichnis', entries: [
        { text: 'KAF01: Kafka, Franz, Der Process, 1925', level: 1, page: 1 },
        { text: 'MEY99: Meyer, Anna, Zur Sache, 1999', level: 1, page: 1 },
      ] } },
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/bib.odt`, await buildOdt(doc, margins, 'portrait'));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/bibout ${RT}/bib.odt`, { stdio: 'pipe', timeout: 120000 });
    const resaved = new Uint8Array(readFileSync(`${RT}/bibout/bib.odt`));
    const xml = strFromU8(unzipSync(resaved)['content.xml']);

    check('LO bibliography: all three marks survive', (xml.match(/<text:bibliography-mark/g) ?? []).length === 3,
      xml.match(/<text:bibliography-mark[^>]*>/g));
    check('LO bibliography: a mark keeps its whole record',
      xml.includes('text:author="Kafka, Franz"') && xml.includes('text:publisher="Kurt Wolff"') && xml.includes('text:year="1925"'),
      xml.match(/<text:bibliography-mark[^>]*>/g)?.[0]);
    check('LO bibliography: the index stays one', xml.includes('<text:bibliography '), xml.match(/<text:bibliography[^>-][^>]*>/g));

    const res = importOdt(resaved);
    const cites: N[] = [];
    let index: N = null;
    (function walk(n: N) {
      if (n.type === 'bibliographyEntry') cites.push(n);
      if (n.type === 'tableOfContents') index = n;
      for (const c of n.content ?? []) walk(c);
    })(res.content);
    check('LO bibliography: every citation comes back',
      cites.map((c) => c.attrs.identifier).join(',') === 'KAF01,MEY99,KAF01', cites.map((c) => c.attrs));
    check('LO bibliography: the record comes back with it',
      cites[0]?.attrs?.fields?.author === 'Kafka, Franz' && cites[0]?.attrs?.fields?.year === '1925', cites[0]?.attrs?.fields);
    check('LO bibliography: the type comes back', cites[1]?.attrs?.type === 'article', cites[1]?.attrs?.type);
    check('LO bibliography: the index comes back as one', index?.attrs?.index === 'bibliography', index?.attrs?.index);
    check('LO bibliography: its rows come back',
      (index?.attrs?.entries ?? []).map((e: N) => e.text).join(' | ')
        === 'KAF01: Kafka, Franz, Der Process, 1925 | MEY99: Meyer, Anna, Zur Sache, 1999',
      index?.attrs?.entries);

    // A numbered style keeps its brackets: LibreOffice shows "[1]", not a bare number.
    const numbered: N = { ...doc, content: doc.content.map((b: N) => (b.type === 'tableOfContents'
      ? { ...b, attrs: { ...b.attrs, citationStyle: 'numbered' } } : b)) };
    writeFileSync(`${RT}/bibn.odt`, await buildOdt(numbered, margins, 'portrait'));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/bibnout ${RT}/bibn.odt`, { stdio: 'pipe', timeout: 120000 });
    const nxml = strFromU8(unzipSync(new Uint8Array(readFileSync(`${RT}/bibnout/bibn.odt`)))['content.xml']);
    const shown = [...nxml.matchAll(/<text:bibliography-mark\b[^>]*>([^<]*)</g)].map((m) => m[1]);
    check('LO bibliography: numbered citations keep their brackets', shown.length === 3 && shown.every((t) => /^\[\d+\]$/.test(t)), shown);

    // The file's own brackets stay its own, both ways.
    const round: N = { ...numbered, content: numbered.content.map((b: N) => (b.type === 'tableOfContents'
      ? { ...b, attrs: { ...b.attrs, citeBrackets: { prefix: '(', suffix: ')' } } } : b)) };
    writeFileSync(`${RT}/bibr.odt`, await buildOdt(round, margins, 'portrait'));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/bibrout ${RT}/bibr.odt`, { stdio: 'pipe', timeout: 120000 });
    const rbytes = new Uint8Array(readFileSync(`${RT}/bibrout/bibr.odt`));
    const rshown = [...strFromU8(unzipSync(rbytes)['content.xml']).matchAll(/<text:bibliography-mark\b[^>]*>([^<]*)</g)].map((m) => m[1]);
    check('LO bibliography: a file\'s own brackets show', rshown.length === 3 && rshown.every((t) => /^\(\d+\)$/.test(t)), rshown);
    const rindex = importOdt(rbytes).content.content.find((b: N) => b.type === 'tableOfContents');
    check('LO bibliography: its brackets come back', rindex?.attrs?.citeBrackets?.prefix === '(' && rindex?.attrs?.citeBrackets?.suffix === ')', rindex?.attrs);
  });

  it('survives a `soffice` re-save of named list styles', { timeout: 180000 }, async () => {
    const { builtinStyleSheet } = await import('../src/lib/styles/styleSheet');
    const sheet = builtinStyleSheet();
    sheet.list['Prüfliste'] = {
      name: 'Prüfliste',
      levels: [
        { kind: 'number', numType: 'upper-roman-paren', markerAlign: 'right', indentCm: 0.5 },
        { kind: 'bullet', bulletChar: '✓' },
        { kind: 'number', numType: 'lower-alpha' },
      ],
    };
    const doc: N = { type: 'doc', content: [
      { type: 'orderedList', attrs: { listStyleName: 'Prüfliste' }, content: [
        LI(P(null, T('one')), { type: 'bulletList', content: [LI(P(null, T('sub')))] }),
        LI(P(null, T('two'))),
      ] },
      P(null, T('between')),
      { type: 'bulletList', attrs: { listStyleName: 'Diamond Bullets' }, content: [LI(P(null, T('dash')))] },
      // A bullet tree under the same style: level 1 is a number level, so the style
      // decides the kind and LibreOffice must render (and keep) the numbering.
      { type: 'bulletList', attrs: { listStyleName: 'Prüfliste' }, content: [
        LI(P(null, T('mix')), { type: 'bulletList', content: [LI(P(null, T('mixsub')))] }),
      ] },
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/ls.odt`, await buildOdt(doc, margins, 'portrait', undefined, null, 'A4', sheet));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/lsout ${RT}/ls.odt`, { stdio: 'pipe', timeout: 120000 });
    const resaved = new Uint8Array(readFileSync(`${RT}/lsout/ls.odt`));
    const files = unzipSync(resaved);
    const xml = strFromU8(files['content.xml']);
    const stylesXml = strFromU8(files['styles.xml']);

    // LibreOffice keeps the named reference and the definition (probed) — this is
    // the assignment surviving a real editor, not just our own reader.
    check('LO lists: the definition stays named in styles.xml',
      /<text:list-style style:name="Prüfliste"/.test(stylesXml), stylesXml.match(/<text:list-style[^>]*>/g));
    check('LO lists: the list still references it', xml.includes('text:style-name="Prüfliste"'), xml.match(/<text:list [^>]*>/g));

    const res = importOdt(resaved);
    const lists = (res.content.content ?? []).filter((n: N) => n.type === 'orderedList' || n.type === 'bulletList');
    check('LO lists: the assignment comes back', lists[0]?.attrs?.listStyleName === 'Prüfliste', lists[0]?.attrs);
    check('LO lists: the built-in assignment comes back', lists[1]?.attrs?.listStyleName === 'Diamond Bullets', lists[1]?.attrs);
    check('LO lists: no per-level attrs accrete',
      !lists[0]?.attrs?.listStyleType && !lists[0]?.attrs?.indent && !lists[0]?.attrs?.markerAlign, lists[0]?.attrs);
    const imported = res.styles.list['Prüfliste'];
    check('LO lists: the definition comes back', imported?.levels[0]?.numType === 'upper-roman-paren'
      && imported?.levels[0]?.markerAlign === 'right' && imported?.levels[1]?.bulletChar === '✓', imported?.levels?.slice(0, 2));
    check('LO lists: the level indent survives the unit round-trip',
      Math.abs((imported?.levels[0]?.indentCm ?? 0) - 0.5) < 0.02, imported?.levels[0]);
    check('LO lists: the species-mismatched tree keeps the style',
      lists[2]?.attrs?.listStyleName === 'Prüfliste', lists[2]?.attrs);
    check('LO lists: its kinds come back as the levels say (number, then bullet)',
      lists[2]?.type === 'orderedList' && lists[2]?.content?.[0]?.content?.[1]?.type === 'bulletList', lists[2]);
  });

  it('keeps a list restarted at 1 under a list style starting at 3 through a `soffice` re-save, both formats', { timeout: 240000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const { effectiveListLevel } = await import('../src/lib/styles/listStyles');
    const { listStart } = await import('../src/lib/utils/orderedListTypes');
    const sheet = builtinStyleSheet();
    sheet.list.From3 = { name: 'From3', levels: [{ kind: 'number', numType: 'decimal', startAt: 3 }] };
    const list = (start: number | null, text: string): N => ({ type: 'orderedList', attrs: { listStyleName: 'From3', start },
      content: [LI(P(null, T(text))), LI(P(null, T(`${text}2`)))] });
    const doc: N = { type: 'doc', content: [list(null, 'inherits'), P(null, T('between')), list(1, 'restarted')] };
    mkdirSync(`${RT}/st`, { recursive: true });
    for (const [ext, build, read] of [['odt', buildOdt, importOdt], ['docx', buildDocx, importDocx]] as const) {
      writeFileSync(`${RT}/st/s.${ext}`, await (build as (...a: unknown[]) => Promise<Uint8Array>)(doc, margins, 'portrait', undefined, null, 'A4', sheet));
      execSync(`soffice --headless --convert-to ${ext} --outdir ${RT}/st/out ${RT}/st/s.${ext}`, { stdio: 'pipe', timeout: 120000 });
      const res = (read as (b: Uint8Array) => N)(new Uint8Array(readFileSync(`${RT}/st/out/s.${ext}`)));
      const lists = (res.content.content ?? []).filter((n: N) => n.type === 'orderedList');
      // The numbers the items show (LibreOffice's DOCX may cut a list into continued parts).
      let style: N = null;
      const shown = lists.flatMap((n: N) => {
        if (n.attrs?.listStyleName) style = res.styles.list[n.attrs.listStyleName] ?? null;
        const start = listStart(n.attrs?.start, effectiveListLevel(n.attrs ?? {}, true, style, 1).startAt);
        return (n.content ?? []).map((_: N, i: number) => start + i);
      });
      check(`LO lists (${ext}): the inheriting list counts from 3, the restarted one from 1`, JSON.stringify(shown) === '[3,4,1,2]', lists.map((n: N) => n.attrs));
    }
  });

  // The one leg where a foreign consumer resolves our styles instead of our own
  // importer: duplicate or dangling definitions surface here, not in the round trips.
  it('resolves the DOCX style chain as the editor does (soffice → fodt)', { timeout: 180000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const doc: N = { type: 'doc', content: [
      P({ styleName: 'Title' }, T('Der Titel')),
      { type: 'heading', attrs: { level: 1 }, content: [T('Kapitel')] },
      { type: 'heading', attrs: { level: 2 }, content: [T('Abschnitt')] },
      P(null, T('Fließtext.')),
      // The table style used to make the library drop its factory set, w:docDefaults
      // (default font, size, language) included — keep one in this fixture forever.
      { type: 'table', attrs: { tableStyle: 'Box List Blue' }, content: [
        { type: 'tableRow', content: [
          { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [P(null, T('Zelle'))] },
        ] },
      ] },
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/res.docx`, await buildDocx(doc));
    execSync(`soffice --headless --convert-to fodt --outdir ${RT}/resout ${RT}/res.docx`, { stdio: 'pipe', timeout: 120000 });
    const fodt = readFileSync(`${RT}/resout/res.fodt`, 'utf8');
    const style = (name: string) =>
      new RegExp(`<style:style style:name="${name}"[^>]*>[\\s\\S]*?</style:style>`).exec(fodt)?.[0] ?? '';

    // The chain: Heading carries the sans font and bold, the levels size it.
    const heading = style('Heading');
    check('LO resolve: Heading is Arial', /style:font-name="Arial"|fo:font-family="[^"]*Arial/.test(heading), heading);
    check('LO resolve: Heading is bold', /fo:font-weight="bold"/.test(heading), heading);
    const h1 = style('Heading_20_1');
    check('LO resolve: Heading 1 inherits from Heading', /style:parent-style-name="Heading"/.test(h1), h1);
    check('LO resolve: Heading 1 is 18pt', /fo:font-size="18pt"/.test(h1), h1);
    const h2 = style('Heading_20_2');
    check('LO resolve: Heading 2 inherits from Heading', /style:parent-style-name="Heading"/.test(h2), h2);
    check('LO resolve: Heading 2 is 16pt', /fo:font-size="16pt"/.test(h2), h2);
    const title = style('Title');
    check('LO resolve: Title inherits from Heading', /style:parent-style-name="Heading"/.test(title), title);
    check('LO resolve: Title is 28pt', /fo:font-size="28pt"/.test(title), title);
    // w:docDefaults arrive on Standard itself, the style LibreOffice maps "Normal" onto.
    const defaults = style('Standard');
    check('LO resolve: the default font arrives', /Times New Roman/.test(defaults), defaults);
    check('LO resolve: the default size arrives', /fo:font-size="12pt"/.test(defaults), defaults);
  });

  it('survives a `soffice` re-save of preset and shaded shapes, both formats', { timeout: 240000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const { presetGeometry } = await import('../src/lib/utils/shapePresets');
    // A Word preset with an adjust value and a flip, and the same geometry as a freeform
    // whose shaded faces and own text area LibreOffice has to keep.
    const preset = { name: 'cube', adj: { adj: 40000 }, flipH: true };
    const cube = presetGeometry(preset, 192 * 9525, 96 * 9525);
    const style = { fillColor: '#FFD320', strokeColor: '#3465A4' };
    const doc: N = { type: 'doc', content: [
      PBX({ width: 192, height: 96, ...style, shapePath: cube.path, shapeTextArea: cube.textArea, shapePreset: preset }, P(null, T('preset'))),
      PBX({ width: 192, height: 96, ...style, shapePath: cube.path, shapeTextArea: [10, 20, 80, 90] }, P(null, T('freeform'))),
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/shapes.odt`, await buildOdt(doc, margins, 'portrait'));
    writeFileSync(`${RT}/shapes.docx`, await buildDocx(doc, margins, 'portrait'));
    for (const ext of ['odt', 'docx'] as const) {
      execSync(`soffice --headless --convert-to ${ext} --outdir ${RT}/shapesout ${RT}/shapes.${ext}`, { stdio: 'pipe', timeout: 120000 });
      const bytes = new Uint8Array(readFileSync(`${RT}/shapesout/shapes.${ext}`));
      const res = ext === 'odt' ? importOdt(bytes) : importDocx(bytes);
      check(`LO ${ext}: no warnings`, res.warnings.length === 0, [...res.warnings]);
      const [kept, free] = boxesIn(res.content);
      check(`LO ${ext}: the preset stays one, adjust value and flip included`,
        JSON.stringify(kept?.attrs?.shapePreset) === JSON.stringify(preset), kept?.attrs?.shapePreset);
      check(`LO ${ext}: the freeform keeps its shaded faces`,
        (free?.attrs?.shapePath?.match(/[HIJK]/g) ?? []).join('') === 'IK', free?.attrs?.shapePath);
      // LibreOffice's DOCX scales its `a:rect` out of the box, which reads as none.
      const area: number[] = free?.attrs?.shapeTextArea ?? [];
      if (ext === 'odt') check('LO odt: the freeform keeps its text area',
        area.length === 4 && [10, 20, 80, 90].every((v, i) => Math.abs(area[i] - v) < 0.5), area);
      else check('LO docx: a text area out of the box is dropped', !free?.attrs?.shapeTextArea, area);
    }
  });

  // Insert ▸ Chart, WordArt and Layout ▸ Group: LibreOffice re-saving our file keeps an
  // editable chart, a warped box and a group's members. Writer groups no embedded object:
  // its ODT keeps a grouped chart as the picture only; its DOCX keeps the chart (26.2).
  // Two files: beside a grouped chart its DOCX writes both charts into one part (26.2).
  it('survives a `soffice` re-save of a chart, WordArt and a group, both formats', { timeout: 240000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const { chartDataSvgUrl } = await import('../src/lib/import/chart');
    const chart = { kind: 'bar', stacked: false, title: 'Umsatz', legend: true, categories: ['Nord', 'Süd'],
      series: [{ name: 'Q1', color: '#4472C4', values: [4.5, -1.25] }, { name: 'Q2', color: '#ED7D31', values: [2, 3] }] };
    const pic = (attrs: N = {}): N => ({ type: 'image', attrs: { src: chartDataSvgUrl(chart as never, 192, 144), width: 192, height: 144, alt: 'Umsatz', chart, ...attrs } });
    const find = (n: N, type: string, out: N[] = []): N[] => {
      if (n?.type === type) out.push(n);
      for (const c of n?.content ?? []) find(c, type, out);
      return out;
    };
    const docs: Record<string, N> = {
      objects: { type: 'doc', content: [
        P(null, pic()),
        PBX({ width: 288, height: 96, fixedHeight: true, textWarp: 'textArchUp' }, P({ textAlign: 'center' }, T('Bogen', { type: 'bold' }))),
      ] },
      group: { type: 'doc', content: [P(null, T('Gruppe '), { type: 'frameGroup', attrs: { width: 336, height: 192 }, content: [
        TBX({ width: 144, height: 96, wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 0, fillColor: '#DDEEFF' }, P(null, T('Kasten'))),
        pic({ wrap: 'through', inFront: true, wrapOffset: 3.81, wrapOffsetY: 1.27 }),
      ] })] },
    };
    mkdirSync(RT, { recursive: true });
    for (const [name, doc] of Object.entries(docs)) {
      writeFileSync(`${RT}/${name}.odt`, await buildOdt(doc, margins, 'portrait'));
      writeFileSync(`${RT}/${name}.docx`, await buildDocx(doc, margins, 'portrait'));
    }
    for (const ext of ['odt', 'docx'] as const) {
      const read = (name: string) => {
        execSync(`soffice --headless --convert-to ${ext} --outdir ${RT}/objectsout ${RT}/${name}.${ext}`, { stdio: 'pipe', timeout: 120000 });
        const bytes = new Uint8Array(readFileSync(`${RT}/objectsout/${name}.${ext}`));
        const res = ext === 'odt' ? importOdt(bytes) : importDocx(bytes);
        check(`LO ${ext} ${name}: no warnings`, res.warnings.length === 0, [...res.warnings]);
        return res.content;
      };
      const objects = read('objects');
      const c = find(objects, 'image')[0]?.attrs.chart;
      check(`LO ${ext}: the chart stays editable, its kind, rows and values kept`, c?.kind === 'bar' && JSON.stringify(c.categories) === JSON.stringify(chart.categories)
        && JSON.stringify(c.series.map((s: N) => s.values)) === JSON.stringify(chart.series.map((s) => s.values)), c);
      check(`LO ${ext}: the chart keeps its alt text`, find(objects, 'image')[0]?.attrs.alt === 'Umsatz', find(objects, 'image')[0]?.attrs.alt);
      check(`LO ${ext}: the WordArt keeps its warp`, find(objects, 'textBox').some((b) => b.attrs.textWarp === 'textArchUp'));
      const group = find(read('group'), 'frameGroup')[0];
      const members = group ? group.content.map((m: N) => m.type) : [];
      check(`LO ${ext}: the group keeps its box and its chart's picture`, JSON.stringify(members) === '["textBox","image"]', members);
      if (ext === 'docx') check('LO docx: the grouped chart stays one', !!find(group, 'image')[0]?.attrs.chart);
    }
  });

  // A picture the file only links to (utils/linkedPicture.ts): one LibreOffice can load beside
  // one it cannot, and one a level below the folder the re-save goes to.
  it('survives a `soffice` re-save of linked pictures, both formats', { timeout: 240000 }, async () => {
    const { buildDocx } = await import('../src/lib/export/docx');
    const { importDocx } = await import('../src/lib/import/docx');
    const { placeholderImage } = await import('../src/lib/import/imageFormats');
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/beside.png`, Buffer.from(PNG.split(',')[1], 'base64'));
    const local = pathToFileURL(`${realpathSync(RT)}/beside.png`).href;
    const pic = (linked: string, attrs: N = {}): N => ({ type: 'image', marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }],
      attrs: { src: placeholderImage('Image', 160, 80), width: 160, height: 80, alt: 'Alt text', linked, ...attrs } });
    const doc: N = { type: 'doc', content: [P(null, pic(local)), P(null, pic('https://pictures.invalid/a.png?x=1&y=2', { crop: { l: 0.1, t: 0.2, r: 0, b: 0 } })), P(null, pic('beside.png'))] };
    for (const ext of ['odt', 'docx'] as const) {
      writeFileSync(`${RT}/linked.${ext}`, ext === 'odt' ? await buildOdt(doc, margins, 'portrait') : await buildDocx(doc, margins, 'portrait'));
      execSync(`soffice --headless --convert-to ${ext} --outdir ${RT}/linkedout ${RT}/linked.${ext}`, { stdio: 'pipe', timeout: 120000 });
      const bytes = new Uint8Array(readFileSync(`${RT}/linkedout/linked.${ext}`));
      const found: N[] = [];
      (function walk(n: N) { if (n?.type === 'image') found.push(n); for (const c of n?.content ?? []) walk(c); })((ext === 'odt' ? importOdt(bytes) : importDocx(bytes)).content);
      // It saves file addresses relative or whole, so they count by where they lead.
      const lead = found.map((n) => new URL(n.attrs.linked ?? 'x:', pathToFileURL(`${RT}/linkedout/`)).href.replace('/private/', '/'));
      const beside = local.replace('/private/', '/');
      check(`LO ${ext}: every address`, JSON.stringify(lead) === JSON.stringify([beside, 'https://pictures.invalid/a.png?x=1&y=2', beside]), found.map((n) => n.attrs.linked));
      check(`LO ${ext}: size, alt text and link`, found.every((n) => Math.abs(n.attrs.width - 160) < 1 && Math.abs(n.attrs.height - 80) < 1 && n.attrs.alt === 'Alt text'
        && n.marks?.[0]?.attrs.href === 'https://example.org/'), found);
      const crop = found[1]?.attrs.crop;
      // Its DOCX writer needs the picture's size for a crop, which one out of reach has not.
      if (ext === 'odt') check(`LO ${ext}: the crop`, Math.abs(crop?.l - 0.1) < 0.01 && Math.abs(crop?.t - 0.2) < 0.01, crop);
    }
  });

  // A shape's text is drawing text to LibreOffice: a formatted link in it must keep its text.
  it('survives a `soffice` re-save of a formatted link in a shape', { timeout: 180000 }, async () => {
    const link = { type: 'link', attrs: { href: 'https://example.com' } };
    const doc: N = { type: 'doc', content: [
      PBX({ width: 200, height: 120, wrap: 'topBottom', shapeKind: 'diamond' },
        P(null, T('a '), T('link', { type: 'bold' }, link), T(' b', { type: 'italic' }), T(' after'))),
    ] };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/shapelink.odt`, await buildOdt(doc));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/shapelinkout ${RT}/shapelink.odt`, { stdio: 'pipe', timeout: 120000 });
    const runs = boxesIn(importOdt(new Uint8Array(readFileSync(`${RT}/shapelinkout/shapelink.odt`))).content)[0]?.content?.[0]?.content ?? [];
    check('LO shape link: the text stays', runs.map((r: N) => r.text).join('') === 'a link b after', runs.map((r: N) => r.text));
    const marks = (runs.find((r: N) => r.text === 'link')?.marks ?? []).map((m: N) => m.type).sort();
    check('LO shape link: the run stays a bold link', JSON.stringify(marks) === '["bold","link"]', marks);
  });

  // Document assembly: LibreOffice drops conditional text and a hidden paragraph whose
  // condition's ooow: prefix is undeclared, and a database field naming no database.
  it('survives a `soffice` re-save of merge fields, user variables, conditions and a linked section', { timeout: 180000 }, async () => {
    const vars = [{ name: 'firma', value: 'Muster & <Co>' }, { name: 'anzahl', value: '3' }];
    const doc: N = { type: 'doc', content: [
      P(null, T('An '), { type: 'mergeField', attrs: { name: 'First Name' } }, T(' von '), { type: 'variableField', attrs: { name: 'firma', text: vars[0].value } },
        { type: 'conditionalText', attrs: { condition: 'anzahl > 2 and firma != "x"', then: 'viele', else: 'Gruß', text: 'viele' } }),
      P(null, { type: 'hiddenParagraph', attrs: { condition: 'anzahl == 3' } }, T('verborgen')),
      P({ linkSource: 'Teil B.odt' }, T('verknüpft')),
      // Over a variable the document does not declare: the save declares it empty.
      P(null, { type: 'hiddenParagraph', attrs: { condition: 'rest > 2' } },
        { type: 'conditionalText', attrs: { condition: 'rest == ""', then: 'leer', else: 'voll', text: 'leer' } }),
      P(null, { type: 'conditionalText', attrs: { condition: '«Title» != ""', then: 'Dear «Title» «First Name»', else: 'Dear Sir or Madam', columns: ['Title', 'First Name'], text: '' } }),
    ] };
    const props: N = { title: '', subject: '', author: '', keywords: '', description: '', variables: vars };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/asm.odt`, await buildOdt(doc, margins, 'portrait', undefined, null, 'A4', undefined, undefined, 'add', false, undefined, props));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/asmout ${RT}/asm.odt`, { stdio: 'pipe', timeout: 120000 });
    const res = importOdt(new Uint8Array(readFileSync(`${RT}/asmout/asm.odt`)));
    const inl = (res.content.content ?? []).flatMap((b: N) => b.content ?? []);
    for (const type of ['mergeField', 'variableField', 'conditionalText', 'hiddenParagraph']) {
      check(`LO: ${type} survives`, inl.some((n: N) => n.type === type), inl.map((n: N) => n.type));
    }
    check('LO: the variables survive', JSON.stringify(res.props.variables) === JSON.stringify([...vars, { name: 'rest', value: '' }]), res.props.variables);
    const last = (res.content.content?.[3]?.content ?? []).map((n: N) => `${n.type}:${n.attrs?.condition}`);
    check('LO: conditions over an undeclared variable stay editable', last.join() === 'hiddenParagraph:rest > 2,conditionalText:rest == ""', last);
    const letter = (res.content.content?.[4]?.content ?? []).map((n: N) => `${n.attrs?.then}|${n.attrs?.else}|${n.attrs?.columns}`);
    check('LO: the columns a text names survive', letter.join() === 'Dear «Title» «First Name»|Dear Sir or Madam|Title,First Name', letter);
    // beside the document, not inside its package (`asm.odt/Teil B.odt`)
    const link = String(res.content.content?.[2]?.attrs?.linkSource ?? '');
    check('LO: the linked section survives', link.endsWith('/Teil B.odt') && !link.includes('.odt/'), link);
  });

  it('survives a `soffice` re-save of the record-changes flag', { timeout: 180000 }, async () => {
    const doc: N = { type: 'doc', content: [P(null, T('Ein Satz.'))] };
    const bytes = await buildOdt(doc, margins, 'portrait', undefined, null, 'A4', undefined,
      undefined, 'add', false, undefined, undefined, false, undefined, undefined, undefined, true);
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/rec.odt`, bytes);
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/recout ${RT}/rec.odt`, { stdio: 'pipe', timeout: 120000 });
    const resaved = new Uint8Array(readFileSync(`${RT}/recout/rec.odt`));
    const xml = strFromU8(unzipSync(resaved)['content.xml']);

    // LibreOffice keeps the empty registry for the flag alone, which is what makes it
    // the document's setting rather than the editor's.
    check('LO: the flag comes back', /<text:tracked-changes[^>]*text:track-changes="true"/.test(xml),
      xml.match(/<text:tracked-changes[^>]*>/g));
    check('LO: and the importer reads it', importOdt(resaved).recordChanges === true);
  });
  it('opens our RTF whole behind a shape holding a note, with its run formats, ruby and frames', { timeout: 120000 }, () => {
    const X = (text: string, attrs: N) => T(text, { type: 'textStyle', attrs });
    const box = (attrs: N, ...content: N[]): N => ({ type: 'textBox', attrs: { width: 200, height: 80, wrap: 'left', ...attrs }, content });
    const ref = (id: string): N => ({ type: 'noteRef', attrs: { id, kind: 'footnote', text: id } });
    const doc: N = { type: 'doc', content: [
      P(null, box({}, P(null, T('inbox '), ref('1'))), T('beside')), P(null, box({ shapeKind: 'ellipse' }, P(null, T('oval '), ref('2'))), T('beside')),
      P(null, { type: 'ruby', attrs: { base: '漢字', text: 'かんじ' } }, X('marks', { emphasis: 'dot above' }), X('lines', { textCombine: 'round' }), X('langue', { lang: 'fr-FR' }), X('boxed', { textBorder: '1pt solid #FF0000' })),
      P({ dropCap: { lines: 3, length: 1, distance: 0, style: null } }, T('Dropped')), P(null, T('ENDE')),
      { type: 'noteSection', content: ['1', '2'].map((id) => ({ type: 'note', attrs: { id, kind: 'footnote' }, content: [T(`note ${id}`)] })) }] };
    const margins = { top: 2, bottom: 2, left: 2, right: 2 };
    writeFileSync(`${RT}/beside.rtf`, rtfDocument(getSchema(extensions).nodeFromJSON(doc), { widthCm: 21, heightCm: 29.7, margins }, { title: 'T' }));
    execFileSync('soffice', ['--headless', '--convert-to', 'fodt', '--outdir', RT, `${RT}/beside.rtf`], { stdio: 'ignore' });
    const xml = readFileSync(`${RT}/beside.fodt`, 'utf8');
    for (const s of ['inbox', 'oval', 'note 1', 'note 2', '>漢字<', 'かんじ', 'ropped', 'ENDE', 'style:text-emphasize="dot above"', 'style:text-combine="lines"', 'fo:language="fr"', 'loext:border="0.99pt solid #ff0000"']) expect(xml, s).toContain(s);
  });

  it('takes text without a colour as automatic, light on a dark fill, in our ODT', { timeout: 120000 }, async () => {
    const cell: N = { type: 'tableCell', attrs: { backgroundColor: '#1F3864' }, content: [P(null, T('light'))] };
    writeFileSync(`${RT}/dark.odt`, await buildOdt({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell] }] }] }));
    execFileSync('soffice', ['--headless', '--convert-to', 'fodt', '--outdir', RT, `${RT}/dark.odt`], { stdio: 'ignore' });
    const base = /<style:default-style style:family="paragraph">.*?<\/style:default-style>/s.exec(readFileSync(`${RT}/dark.fodt`, 'utf8'))?.[0] ?? '';
    check('LO: text without a colour stays automatic', base.includes('style:use-window-font-color="true"') && !base.includes('fo:color='), base);
  });

  it('opens our RTF with its text, formatting, lists, table, picture and notes', { timeout: 240000 }, async () => {
    const schema = getSchema(extensions);
    const cellP = (text: string, type = 'tableCell', attrs: N = {}): N => ({ type, attrs, content: [P(null, T(text))] });
    const doc: N = { type: 'doc', content: [
      { type: 'heading', attrs: { level: 1 }, content: [T('Überschrift', { type: 'bookmark', attrs: { name: 'oben' } })] },
      P(null, T('nach oben', { type: 'link', attrs: { href: '#oben' } })),
      P({ textAlign: 'center' }, T('fett', { type: 'bold' }), T(' und '),
        T('rot', { type: 'textStyle', attrs: { color: '#FF0000', fontFamily: 'Courier New', fontSize: '16pt' } }),
        T(' Link', { type: 'link', attrs: { href: 'https://example.org/' } }),
        { type: 'noteRef', attrs: { id: 'a', kind: 'footnote', text: '1' } }, T(' 日本 😀'),
        { type: 'noteRef', attrs: { id: 'b', kind: 'footnote', text: '*' } }, T(' siehe '),
        { type: 'crossRef', attrs: { name: 'oben', format: 'text', text: 'Überschrift' } },
        T(' Kontur', { type: 'textStyle', attrs: { outline: true, shadow: true } }), T(' vertieft', { type: 'textStyle', attrs: { relief: 'engraved' } })),
      { type: 'bulletList', content: [LI(P(null, T('eins')), { type: 'orderedList', content: [LI(P(null, T('innen')))] }), LI(P(null, T('zwei')))] },
      { type: 'table', content: [
        { type: 'tableRow', content: [cellP('A', 'tableHeader', { rowspan: 2 }), cellP('B', 'tableHeader')] },
        { type: 'tableRow', content: [cellP('C', 'tableCell', { backgroundColor: '#00FF00', borderBottom: '2pt dashed #0000FF' })] },
      ] },
      P({ borderTop: '1.5pt double #FF0000', borderBottom: '0.5pt solid #000000', borderPadding: 4 }, T('gerahmt')),
      P(null, T('Bild '), IMGN(96, 48)),
      P(null, IMGN(64, 64, undefined, undefined, 'right'), T('umflossen')),
      P({ tabStops: '3c;9r.' }, T('Tab\tmitte\trechts')),
      P({ dir: 'rtl' }, T('مرحبا', { type: 'bold' }), T(' بالعالم', { type: 'textStyle', attrs: { fontSize: '18pt' } })),
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'a', kind: 'footnote', text: '1' }, content: [T('Die Fußnote.')] },
        { type: 'note', attrs: { id: 'b', kind: 'footnote', label: '*', text: '*' }, content: [T('Die Sternnote.')] }] },
    ] };
    const page = { widthCm: 21, heightCm: 29.7, margins };
    mkdirSync(RT, { recursive: true });
    writeFileSync(`${RT}/ours.rtf`, rtfDocument(schema.nodeFromJSON(doc), page, { title: 'RTF' }));
    // As File ▸ Export writes it: every recorded change accepted.
    const sinkDoc = settledDoc(schema.nodeFromJSON(kitchenSinkDoc()), true);
    writeFileSync(`${RT}/sink.rtf`, rtfDocument(sinkDoc, { ...page, hf: kitchenSinkOptions().hf }, { title: 'Sink' }, kitchenSinkSheet()));
    execSync(`soffice --headless --convert-to odt --outdir ${RT}/rtfout ${RT}/ours.rtf ${RT}/sink.rtf`, { stdio: 'pipe', timeout: 180000 });
    const files = unzipSync(new Uint8Array(readFileSync(`${RT}/rtfout/ours.odt`)));
    const xml = strFromU8(files['content.xml']);
    const res = importOdt(new Uint8Array(readFileSync(`${RT}/rtfout/ours.odt`)));
    const json = JSON.stringify(res.content);
    for (const text of ['Überschrift', 'fett', 'rot', 'Link', '日本 😀', 'eins', 'innen', 'zwei', 'A', 'B', 'C', 'Die Fußnote.']) {
      check(`LO RTF: "${text}" comes back`, json.includes(`"${text}`) || json.includes(text), text);
    }
    const blocks: N[] = res.content.content ?? [];
    check('LO RTF: the heading stays a level-1 heading', blocks[0]?.type === 'heading' && blocks[0]?.attrs?.level === 1, blocks[0]);
    check('LO RTF: bold, colour, font, size and link survive', /"bold"/.test(json) && /#ff0000/i.test(json) && /Courier New/.test(json) && /16pt/.test(json) && /example\.org/.test(json));
    check('LO RTF: the bookmark and the link to it survive', /text:bookmark(-start)? text:name="oben"/.test(xml) && /xlink:href="#oben"/.test(xml));
    check('LO RTF: a note hangs from its number', /<style:style style:name="Footnote"[^>]*>\s*<style:paragraph-properties[^>]*fo:margin-left="0\.6cm"[^>]*fo:text-indent="-0\.6cm"/.test(strFromU8(files['styles.xml'])), strFromU8(files['styles.xml']).match(/style:name="Footnote"[^]{0,300}/)?.[0]);
    check('LO RTF: the lists nest', /<text:list [^>]*>[\s\S]*<text:list>[\s\S]*innen/.test(xml));
    check('LO RTF: the table keeps its merged cell and shading', /table:number-rows-spanned="2"/.test(xml) && /#00ff00/i.test(strFromU8(files['content.xml'])));
    check('LO RTF: a cell keeps its own rule', /fo:border-bottom="[^"]*dashed[^"]*#0000ff"/i.test(xml), xml.match(/<style:table-cell-properties[^>]*>/g));
    check('LO RTF: the picture is embedded', Object.keys(files).some((f) => f.startsWith('Pictures/')));
    check('LO RTF: the footnote is one', /text:note-class="footnote"/.test(xml));
    check('LO RTF: a note keeps its own mark, and no number beside it', /<text:note-citation text:label="\*">\*<\/text:note-citation>/.test(xml)
      && !/\*<text:note /.test(xml), xml.match(/.{40}<text:note-citation[^/]*/g));
    check('LO RTF: a field keeps the text it shows', /siehe Überschrift/.test(xml), xml.match(/siehe.{0,40}/));
    // Relief engraved (`\impr`): LibreOffice reads back no `\embo`, not even its own (probed, 26.2).
    // LibreOffice writes lengths in its locale's unit: cm here, inches under en-US.
    const cm = (m: RegExpExecArray | null) => (m ? +m[1] * { cm: 1, in: 2.54, mm: 0.1 }[m[2] as 'cm' | 'in' | 'mm'] : NaN);
    const stops = xml.match(/<style:tab-stop [^>]*>/g) ?? [];
    const stopAt = (at: number, rest: RegExp) => stops.some((t) => Math.abs(cm(/style:position="([\d.]+)(cm|in|mm)"/.exec(t)) - at) < 0.02 && rest.test(t));
    check('LO RTF: tab stops keep kind, place and leader', stopAt(3, /style:type="center"\/>/)
      && stopAt(9, /style:type="right" style:leader-style="dotted" style:leader-text="."\/>/), stops);
    check('LO RTF: outline, shadow and relief survive', /style:text-outline="true"/.test(xml) && /fo:text-shadow="(?!none)/.test(xml) && /style:font-relief="engraved"/.test(xml));
    check('LO RTF: right-to-left text keeps its weight and size', /style:font-weight-complex="bold"/.test(xml) && /style:font-size-complex="18pt"/.test(xml));
    // 1.5pt double, 0.5pt solid, 4pt (0.141 cm) from the text.
    const para = (xml.match(/<style:paragraph-properties[^>]*border[^>]*>/g) ?? []).find((t) => /fo:border-top="1\.5\d*pt double #ff0000"/i.test(t)) ?? '';
    check('LO RTF: a paragraph keeps its rules and their padding', /fo:border-bottom="0\.5\d*pt solid #000000"/i.test(para)
      && Math.abs(cm(/fo:padding-top="([\d.]+)(cm|in|mm)"/.exec(para)) - 0.141) < 0.01, xml.match(/<style:paragraph-properties[^>]*border[^>]*>/g));
    // The picture wrapped at the right: text on its left, its frame flush with the right margin.
    const right = [...xml.matchAll(/<draw:frame[^>]*draw:style-name="([^"]+)"[^>]*svg:x="[\d.]+(?:cm|in|mm)"[^>]*>/g)]
      .find((m) => Math.abs(cm(/svg:width="([\d.]+)(cm|in|mm)"/.exec(m[0])) - 64 * 2.54 / 96) < 0.01);
    check('LO RTF: a wrapped picture floats at its side, the text beside it', !!right
      && new RegExp(`style:name="${right[1]}"[^>]*>\\s*<style:graphic-properties[^>]*style:wrap="left"`).test(xml)
      && Math.abs(cm(/x="([\d.]+)(cm|in|mm)"/.exec(right[0])) + 64 * 2.54 / 96 - (21 - margins.left - margins.right)) < 0.05, right?.[0]);
    const leftCm = cm(/<style:page-layout-properties[^>]*fo:margin-left="([\d.]+)(cm|in|mm)"/.exec(strFromU8(files['styles.xml'])));
    check('LO RTF: the page margins hold', Math.abs(leftCm - 2.5) < 0.02, leftCm);
    const sink = JSON.stringify(importOdt(new Uint8Array(readFileSync(`${RT}/rtfout/sink.odt`))).content);
    check('LO RTF: the kitchen sink opens with its headings', ['Zeichenformatierung', 'Alle Funktionen'].every((s) => sink.includes(s)));
    // Every word the sink shows comes back: fields by their text, boxes set apart.
    // A formula is a formula object there, not its LaTeX.
    let latex = '';
    sinkDoc.descendants((n) => { if (n.type.name === 'formula') latex += ` ${n.attrs.latex}`; return true; });
    const lost = lostWords(shownText(sinkDoc), strFromU8(unzipSync(new Uint8Array(readFileSync(`${RT}/rtfout/sink.odt`)))['content.xml']))
      .filter((w) => !words(latex).has(w));
    check('LO RTF: no word of the kitchen sink is lost', !lost.length, lost);
    // Its zones, sections, columns and comments: each section's header and footer, the first
    // page's own, a two-column section, every comment an annotation round its text.
    const sinkFiles = unzipSync(new Uint8Array(readFileSync(`${RT}/rtfout/sink.odt`)));
    const sinkStyles = strFromU8(sinkFiles['styles.xml']), sinkXml = strFromU8(sinkFiles['content.xml']);
    const masters = sinkStyles.match(/<style:master-page[\s\S]*?<\/style:master-page>/g) ?? [];
    check('LO RTF: the zones come back with their fields', masters.some((m) => /Kopfzeile/.test(m) && /<text:page-number/.test(m) && /<text:page-count/.test(m))
      && masters.some((m) => /Fußzeile/.test(m)), masters.map((m) => m.slice(0, 300)));
    check('LO RTF: the second section opens a page style of its own', masters.length >= 2, masters.length);
    check('LO RTF: the columns section keeps two columns', /fo:column-count="2"/.test(sinkXml + sinkStyles));
    const comments = new Set<string>();
    sinkDoc.descendants((n) => { n.marks.forEach((m) => { if (m.type.name === 'comment') comments.add(String(m.attrs.id)); }); });
    check('LO RTF: every comment is an annotation with its range', (sinkXml.match(/<office:annotation-end /g) ?? []).length === comments.size, comments.size);
    // What RTF has a form for stays that thing: a table in a cell, a formula, the notes' numbering.
    check('LO RTF: a table in a cell stays a nested table', /<table:table-cell[^>]*>(?:(?!<\/table:table-cell>)[\s\S])*<table:table /.test(sinkXml));
    // Shapes and WordArt are drawings at their size, a text box a frame holding its text.
    let drawn = 0;
    sinkDoc.descendants((n) => { if (n.type.name === 'textBox' && !n.attrs.textWarp && n.attrs.shapeKind && !['textbox', 'line', 'lineArrow', 'lineDoubleArrow'].includes(n.attrs.shapeKind)) drawn++; return true; });
    const shapes = sinkXml.match(/<draw:custom-shape [^>]*>/g) ?? [];
    check('LO RTF: every drawn shape is a shape', shapes.length >= drawn, { drawn, shapes: shapes.length });
    check('LO RTF: a shape keeps its size', shapes.some((s) => Math.abs(cm(/svg:width="([\d.]+)(cm|in|mm)"/.exec(s)) - 5) < 0.1
      && Math.abs(cm(/svg:height="([\d.]+)(cm|in|mm)"/.exec(s)) - 2.5) < 0.1), shapes);
    check('LO RTF: WordArt is a fontwork shape with its text', /draw:text-path="true"/.test(sinkXml) && /WordArt/.test(sinkXml));
    check('LO RTF: a shape\'s text stands in a frame', /<draw:text-box[^>]*>(?:(?!<\/draw:text-box>)[\s\S])*Form mit Text/.test(sinkXml));
    check('LO RTF: each formula is a formula object', Object.keys(sinkFiles).filter((f) => /^Object \d+\/content\.xml$/.test(f)).length >= 2
      && !/\\frac|\\sqrt/.test(sinkXml), Object.keys(sinkFiles).filter((f) => f.startsWith('Object')));
  });
});
