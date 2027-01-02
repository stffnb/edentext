// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// PDF export that matches the editor exactly AND keeps selectable text. The browser's
// print-time re-render drifts text (vector ≠ hinted metrics) and broke the band masks,
// so we raster the on-screen render and overlay an invisible, positioned text layer.

import { tick } from 'svelte';
import { generateHTML, getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { allPagesDrawn } from '../components/pageWindow.svelte';
import { type Orientation } from '../storage/pageOrientation';
import { cmToPx, DEFAULT_MARGINS, PX_PER_CM, type PageMargins } from '../storage/pageMargins';
import { DEFAULT_TAB_INTERVAL_CM } from '../storage/tabInterval';
import { WORD_LAYOUT, type SpacingModel } from '../storage/spacingModel';
import { pageDimsCm, type PageFormat } from '../storage/pageFormat';
import { DEFAULT_HF_DISTANCES, EMPTY_HF_SET, setPerSection, zoneEdges, type HfDistances, type HfDoc, type HfSet } from '../storage/headerFooter';
import { extensions } from '../editor/extensions';
import { paraHides, runHidden } from '../editor/extensions/hiddenText';
import { fillEmphasis, wrapEmphasis } from '../editor/extensions/emphasisMarks';
import { blockText, headingNumbers, type HeadingNumber } from '../editor/extensions/outline';
import { cellEdgeStyles } from '../editor/extensions/tableCellBorders';
import { columnPercents } from '../editor/extensions/tableView';
import { columnSetup, opensPage } from '../editor/extensions/columns';
import { chainParts, effectiveOrderedDef, formatOrdinal, knownNumFormat } from '../utils/orderedListTypes';
import { defaultBulletChar } from '../utils/bulletListTypes';
import { HEADING_TAGS } from '../styles/headings';
import { styleSheet } from '../styles/sheet.svelte';
import { headerRowCount } from '../utils/headerRows';
import { countHeading, openedProperty, outlineLabel, numberingLevel, showsLabel, TEXT_BOX } from '../styles/outlineNumbering';
import { deriveFilename } from '../storage/documentName';
import { featureFace } from '../fonts/fontFeatureSupport';
import { desktopPrintToPdf } from '../storage/desktopFiles';
import { saveDocument } from './saveFile';
import { alignStrip, keepPlaced, stripOf, type PageBox } from '../utils/pageStrip';
import { makePdfA } from './pdfa';
import { bakeFormulas } from './formulaPicture';
import { levelRect, levelTurned } from './turnedText';
import { addTextLayer, type TextRun } from './pdfTextLayer';
import { addPdfNavigation, type PdfInfo, type PdfLink, type PdfOutlineItem, type PdfSpot } from './pdfNav';
import type { PageDecor } from '../storage/pageDecor';
import { documentMarks, hasMark, markOf, type MarkKind } from '../storage/pageMarks';
import { NUMBERS_CSS, alignPictures, keepShortBlocks, placeLineNumbers, takeBreakSpaces, takeFlowFlags, takeNeighbourLooks } from './printNumbers';
import { NOTES_CSS, numberNotes, pageEnds, partRows, placeNotes, tuckBlankLines } from './printNotes';
import { DECOR_CSS, decorBox, type PageLook } from './printDecor';
import { placeTabs } from './printTabs';
import { inkClass } from '../utils/color';
import { inkFills, pageLooks, PrintLook, settleAtoms, takeCellMeasures, takeColumnCuts, takeColumnHyphens, takeLoneRows, takePartHeads, withLooks } from './printLooks';
import { drawZones, marginFrames, fieldBoxes, loadArt, numberStyle, zoneSvg, type DrawnZone, type ZoneSection } from './printZones';
import { blankPages, BOX_SPOT, dropBoxSpots, emptyLine, livePage, placeFrames, PLACES_CSS, sectionEndPages, takePageFields, takePageShifts } from './printPlaces';
import { BAR_STRIP_CM, commentListHtml, esc, markReviewBlocks, printedComments, reviewPrintCss, type CommentLabels, type PrintedComment } from './reviewPrint';

const DEFAULT_COMMENT_LABELS: CommentLabels = { heading: 'Comments', onPage: (n) => `Page ${n}` };
import globalCss from '../../styles/global.css?inline';
import editorCss from '../../styles/editor.css?inline';
import { indexPageText } from '../editor/extensions/indexEntry';
import { linkIndexRows, rowBlocks } from './indexLinks';
import { drawIndexRows, tocAttrsOf, type TocEntry } from '../editor/extensions/tableOfContents';
import { shownPageNumbers } from '../editor/extensions/pageField';
import { opensSectionJson, sectionOpenerEl } from '../utils/sectionOpener';
import { bandReach, isBand, leadingBelow, readVerticalMargins } from '../editor/extensions/pageBreaks';
import { drawnZoom } from '../utils/zoom';
import { bakeFilter, bakeShapeShadow, duotoneCss, duotoneDefs } from '../utils/pictureLook';
import { asDocxDrawing, drawnLook } from '../utils/docxDrawing';
import { bakePicture, dressPicture } from '../utils/pictureOutline';
import { withoutGroups } from '../utils/frameGroups';
import { resolveStyle, styleCss, type StyleSheet } from '../styles/styleSheet';
import { charStyleProps, listMarkerAttrs } from '../editor/extensions/listMarker';
import { paragraphHidden } from '../editor/extensions/userFields';
import { withoutEmptyMergeLines } from '../editor/extensions/mergeField';
import { listStyleAttrs } from '../editor/extensions/listStyle';
import { renderFormula } from '../editor/extensions/formula';
import { placeWraps, WRAP_CSS } from './printWrap';
import { placeHoles } from './printHoles';
import { fitInCell, keepHiddenText, sheetGroups, sheetLayout, type PerSheet } from './printLayout';

const PAGE_GAP = 20; // must match pageBreaks.ts / editor.css --page-gap
const PT = 72 / 96;  // CSS px @96dpi → PDF points

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

// Test seam: the smoke test takes a print page's HTML here and prints it itself, since no
// headless browser can drive a print dialog (docs/headless-testing.md).
const printSink = () => (window as { __edentextPrintSink?: (html: string) => void }).__edentextPrintSink;

export interface PdfOptions {
  source: HTMLElement; // the live `.tiptap` element (editor.view.dom)
  json: Json;          // fallback for the suggested filename
  fileName?: string;   // document name (any extension); overrides the derived name
  orientation?: Orientation;
  pageFormat?: PageFormat;
  numPages?: number;
  /** Labels of the printed comment list; this module has no i18n of its own. */
  commentLabels?: CommentLabels;
  /** Whether the review markup prints at all (`storage/printMarkup`); default on. */
  printMarkup?: boolean;
  /** The share of the pages rastered so far (0…1). */
  onProgress?: (done: number) => void;
  /** Hand the bytes back instead of downloading them (an embedding host saves them). */
  toBytes?: boolean;
  /** Every sheet as the editor lays it out: a section's own paper makes its pages differ. */
  pages?: PageBox[];
  /** The 0-based pages to export, ascending; all when absent. */
  range?: number[];
  /** Bookmarks from the headings (default on); links are always made. */
  bookmarks?: boolean;
  /** Document properties and language for the PDF's info. */
  info?: PdfInfo;
  /** PDF/A-2b for archiving (`pdfa.ts`). */
  pdfa?: boolean;
  /** Hidden text prints where the page shows it (formatting marks on); else it never does. */
  hiddenText?: boolean;
}

type Run = { str: string; x: number; y: number; h: number; w: number; rtl: boolean; turn?: number }; // doc px, relative to .paper top-left

function pageDims(format: PageFormat, orientation: Orientation): { pageW: number; pageH: number } {
  const { w, h } = pageDimsCm(format, orientation);
  return { pageW: w * PX_PER_CM, pageH: h * PX_PER_CM };
}

// Off-screen, scale-1, theme-neutral copy of the live .paper. Rendered identically to
// the editor (no print re-layout), so the raster + measured text positions agree.
function buildClone(paper: HTMLElement, pageW: number, markup: boolean, hidden = false): { holder: HTMLElement; clone: HTMLElement; style: HTMLStyleElement } {
  const clone = paper.cloneNode(true) as HTMLElement;
  if (hidden && paper.classList.contains('show-formatting-marks')) keepHiddenText(clone, hidingStyles());
  fillEmphasis(clone);
  clone.style.transform = 'none';
  clone.style.width = `${pageW}px`; // pin width so capture geometry can't drift on var inheritance
  clone.classList.remove('show-formatting-marks', 'field-shading', 'hf-editing');
  // A form control's button and the tint of an empty one are for the screen only.
  clone.querySelectorAll('.cc-arrow').forEach((el) => el.remove());
  clone.querySelectorAll('.cc-blank').forEach((el) => el.classList.remove('cc-blank'));
  // The margin bar prints at one weight: which one the caret is on is an editing state.
  if (markup) clone.querySelectorAll('.change-bar.active').forEach((el) => el.classList.remove('active'));
  else clone.querySelectorAll('.change-bar-layer').forEach((el) => el.remove());

  // html2canvas paints an inline background from one bounding rect, so a wrapped
  // highlight covers the bold term preceding it on the first line. Lift bold-and-
  // highlighted runs into a later paint pass so the highlight can't cover them.
  clone.querySelectorAll('strong').forEach((el) => {
    if (el.closest('mark') || el.querySelector('mark')) {
      el.style.position = 'relative';
      el.style.zIndex = '1';
    }
  });

  const holder = document.createElement('div');
  holder.setAttribute('data-pdf-export', '');
  holder.style.cssText = 'position:fixed; left:-100000px; top:0; background:#fff;';
  // Theme-neutral: white page, black text, real explicit colors (ignore dark/allBlack).
  holder.style.setProperty('--color-page-bg', '#fff');
  holder.style.setProperty('--color-page-text', '#000');
  // The sheet's edge is the screen's; on paper the page itself is the edge.
  holder.style.setProperty('--color-page-border', 'transparent');
  holder.appendChild(clone);

  const style = document.createElement('style');
  style.textContent = `
[data-pdf-export] .paper, [data-pdf-export] .paper .tiptap { box-shadow:none !important; }
[data-pdf-export] .paper { background:#fff !important; }
[data-pdf-export] .paper .tiptap { background:none !important; }
[data-pdf-export] .column-resize-handle, [data-pdf-export] .row-resize-handle { display:none !important; }
[data-pdf-export] .selectedCell::after { display:none !important; }
[data-pdf-export] :is(.image-resize-handle, .image-rotate-handle, .textbox-hidden-mark) { display:none !important; }
[data-pdf-export] :is(.image-crop, .textbox-rotor) { outline:none !important; }
/* No selection highlight in the output — and its color-mix background computes to a
   color() value html2canvas cannot parse, which aborted the whole capture. */
[data-pdf-export] .ProseMirror-selectednode { background:none !important; outline:none !important; box-shadow:none !important; }
[data-pdf-export] .tiptap .is-editor-empty::before { content:none !important; }
[data-pdf-export] .tiptap [style*="--pdf-outline"]::before { content:var(--pdf-outline) !important; }
/* The ¶ prints transparent and out of flow (in flow only in a columns section), but
   html2canvas copies every style of a pseudo-element, thousands of times over. */
[data-pdf-export] .tiptap :is(p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10):not(.columns-node *)::after { content:none !important; }
[data-pdf-export] .hf-bar { display:none !important; }
[data-pdf-export] .tiptap [data-color] { color:var(--font-color, var(--color-page-text)) !important; }
`;
  return { holder, clone, style };
}

// One box per line: a line mixing directions has a rect per direction run (WebKit splits
// even some single-script lines), and a taller run's rect starts higher on the same line.
function lineRects(rects: DOMRect[]): DOMRect[] {
  const lines: DOMRect[] = [];
  for (const r of rects) {
    const last = lines[lines.length - 1];
    if (last && Math.min(last.bottom, r.bottom) - Math.max(last.top, r.top) > Math.min(last.height, r.height) / 2) {
      const left = Math.min(last.left, r.left), top = Math.min(last.top, r.top);
      lines[lines.length - 1] = new DOMRect(left, top, Math.max(last.right, r.right) - left, Math.max(last.bottom, r.bottom) - top);
    } else lines.push(r);
  }
  return lines;
}

// Invisible-text runs: one per wrapped line of every text node, positioned in doc px
// relative to the .paper top-left (the same frame the raster is cropped in).
function collectRuns(root: HTMLElement): Run[] {
  const base = root.getBoundingClientRect();
  const runs: Run[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const tn = node as Text;
    const text = tn.data;
    if (!text.trim()) continue;
    // Hidden text (the zones' measuring copies) paints nothing, so it is no page's text.
    const style = tn.parentElement && getComputedStyle(tn.parentElement);
    if (style && style.visibility !== 'visible') continue;
    // Turned text is read as it lay before its turn (turnedText.ts).
    const turn = Number(tn.parentElement?.closest<HTMLElement>('[data-turned]')?.dataset.turned ?? 0);
    const rectsOf = () => Array.from(range.getClientRects(), (r) => (turn ? levelRect(r, turn) : r));
    range.selectNodeContents(tn);
    const rects = lineRects(rectsOf().filter((r) => r.width > 0 && r.height > 0));
    if (!rects.length) continue;

    let offset = 0;
    for (let li = 0; li < rects.length; li++) {
      let end: number;
      if (li === rects.length - 1) {
        end = text.length;
      } else {
        // Largest offset whose [offset..mid] still ends on this line (top < next line's top).
        const nextTop = rects[li + 1].top;
        let lo = offset + 1, hi = text.length, best = offset + 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          range.setStart(tn, offset);
          range.setEnd(tn, mid);
          const rs = rectsOf();
          const t = rs.length ? rs[rs.length - 1].top : rects[li].top;
          if (t < nextTop - 0.5) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
        }
        end = best;
      }
      const str = text.slice(offset, end);
      const r = rects[li];
      const [x, y] = turn > 0 ? [-r.top, r.left] : turn ? [r.top, -r.left] : [r.left, r.top];
      if (str.trim()) runs.push({ str, x: x - base.left, y: y - base.top, h: r.height, w: r.width, rtl: style?.direction === 'rtl', turn });
      offset = end;
    }
  }
  return runs;
}

// An item opening with a sub-list has no label and counts nothing (listStyle.ts), nor does
// the rest of one cut at a page end in columns, nor
// does a hidden one in a Word layout (editor.css, pm-hidden-item).
const labelless = (li: Element) => li.hasAttribute('data-item-rest') || /^(UL|OL)$/.test(li.firstElementChild?.tagName ?? '')
  || (li.classList.contains('pm-hidden-item') && !!li.closest(WORD_LAYOUT));

// 1-based ordinal of a li within its list (start attr respected); an item without a
// label stands in a chain at the count before it, as the counter it leaves alone does.
function liOrdinal(li: HTMLElement): number {
  const parent = li.parentElement!;
  const items = Array.from(parent.children);
  const before = items.slice(0, items.indexOf(li)).filter((c) => c.tagName === 'LI' && !labelless(c)).length;
  return parseInt(parent.getAttribute('start') ?? '1', 10) + before - (labelless(li) ? 1 : 0);
}

// The marker text the browser renders for a list item: the depth bullet/bulletChar
// for a <ul>, the effective ordinal (depth cycle 1. → a. → i., explicit type, or
// the multilevel chain "1.2.1.") for an <ol>.
function listMarkerGlyph(li: HTMLElement, root: HTMLElement): string {
  const parent = li.parentElement;
  if (!parent) return '';
  if (parent.tagName === 'OL') {
    if (parent.getAttribute('data-eff-list-style') === 'multilevel') {
      // The numbered levels it stands in, as listStyle.ts chains them: a cell or box starts anew.
      const chain: (string | null)[] = [];
      for (let e: HTMLElement | null = li; e?.tagName === 'LI'; e = e.parentElement?.parentElement ?? null) {
        const list = e.parentElement!;
        chain.unshift(list.hasAttribute('data-level-counter') ? formatOrdinal(liOrdinal(e), knownNumFormat(list.getAttribute('data-level-format')) ?? '1') : null);
      }
      const shown = parent.getAttribute('data-level-text');
      const numbers = shown ? chainParts<string>(shown, (n) => chain[n - 1]).join('') : chain.filter((n) => n != null).join('.');
      return (parent.getAttribute('data-num-prefix') ?? '') + numbers + (parent.getAttribute('data-num-suffix') ?? '.');
    }
    let olDepth = 0;
    for (let e: HTMLElement | null = parent; e && e !== root; e = e.parentElement) {
      if (e.tagName === 'OL') olDepth++;
    }
    // orderedList.ts's plugin resolves the effective numbering onto data-eff-list-style
    // (re-anchoring nested defaults); olDepth is only a fallback if it is absent.
    const def = effectiveOrderedDef(parent.getAttribute('data-eff-list-style'), olDepth - 1);
    // A list's own label text around the number (orderedList.ts's numPrefix/numSuffix).
    return (parent.getAttribute('data-num-prefix') ?? '') + formatOrdinal(liOrdinal(li), def.numFormat)
      + (parent.getAttribute('data-num-suffix') ?? def.numSuffix);
  }
  // Explicit bulletChar attr wins; otherwise the default cycle keyed by the number
  // of <ul> ancestors (matching editor.css's `ul ul …` depth rules).
  const explicit = parent.getAttribute('data-bullet');
  if (explicit) return explicit;
  let depth = 0;
  for (let e: HTMLElement | null = li.parentElement; e && e !== root; e = e.parentElement) {
    if (e.tagName === 'UL') depth++;
  }
  return defaultBulletChar(depth - 1);
}

// html2canvas can't paint our markers (counter() numbering), so each
// marker becomes a real span boxed exactly as editor.css boxes the ::before — floated, or
// inline where a sized label grows the line — which the class then switches off.
const MARKER_BOX = ['float', 'display', 'position', 'top', 'right', 'min-width', 'margin-left', 'margin-right',
  'white-space', 'line-height', 'text-indent', 'text-align', 'vertical-align', 'justify-content',
  'font-family', 'font-weight', 'font-style', 'font-size', 'color',
  // A picture bullet is the box's background (editor.css): none on every other marker.
  'box-sizing', 'padding-left', 'padding-right', 'background-image', 'background-size', 'background-position', 'background-repeat'];
function materializeListMarkers(root: HTMLElement): void {
  // Every box is read before the first span goes in: a write between reads would
  // restyle the whole copy once per item.
  const labels = Array.from(root.querySelectorAll<HTMLLIElement>('li')).flatMap((li) => {
    if (labelless(li)) return [];
    const picture = !!li.parentElement?.hasAttribute('data-bullet-image');
    const glyph = picture ? '' : listMarkerGlyph(li, root);
    const target = li.querySelector<HTMLElement>(':scope > :is(p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10)') ?? li;
    const before = getComputedStyle(target, '::before');
    // A centred label and the right-aligned one of a centred line: the box has no width (editor.css).
    const width = before.display.endsWith('flex') ? ';width:0' : '';
    return [{ target, glyph, css: MARKER_BOX.map((p) => `${p}:${before.getPropertyValue(p)}`).join(';') + width }];
  });
  root.classList.add('pdf-list-markers');
  for (const { target, glyph, css } of labels) {
    const label = document.createElement('span');
    label.style.cssText = css;
    label.textContent = glyph ? `${glyph} ` : ' '; // the trailing space editor.css puts in every marker
    label.dataset.pdfMarker = '';
    target.insertBefore(label, target.firstChild);
  }
}

// html2canvas knows no counter-set, which outline numbering rewinds the deeper levels
// with, so each numbered heading's ::before gets its label as a string, counted the
// way outlineCss counts: own level up, every deeper one back to its start, a skipped one at it.
function materializeOutlineLabels(root: HTMLElement): void {
  const levels = styleSheet().outline;
  if (!levels?.length) return;
  // Per text (the body, each copy of a header or footer), its boxes by themselves.
  const counted = new Map<string, number[]>(), texts: Element[] = [];
  const heads = root.querySelectorAll<HTMLElement>(`.tiptap :is(${Array.from({ length: 10 }, (_, i) => `h${i + 1}`).join(', ')})`);
  for (const h of Array.from(heads)) {
    const level = numberingLevel({ level: h.tagName.slice(1), numLevel: h.dataset.numLevel ? Number(h.dataset.numLevel) : null }), own = levels[level - 1];
    if (!level || !showsLabel(own) || h.closest(`li, ${TEXT_BOX}`)?.matches('li') || h.closest('[data-page-break-spacer]')) continue;
    const text = h.closest('.tiptap')!;
    if (!texts.includes(text)) texts.push(text);
    const key = `${texts.indexOf(text)}${h.closest(TEXT_BOX) ? ' box' : ''}`, counts = counted.get(key) ?? [];
    counted.set(key, counts);
    countHeading(levels, counts, level);
    const label = outlineLabel(levels, level, counts, formatOrdinal).replace(/ /g, '\u00a0');
    if (label) h.style.setProperty('--pdf-outline', JSON.stringify(label));
  }
}

// html2canvas knows no clip-path, which keeps a note going on over pages off the text between
// its parts (noteParts.ts): each part becomes a box of its own, the later ones under their line.
function partNotes(root: HTMLElement): void {
  const range = document.createRange();
  for (const note of Array.from(root.querySelectorAll<HTMLElement>('.note:has([data-note-gap])'))) {
    const gaps = Array.from(note.querySelectorAll<HTMLElement>('[data-note-gap]')), cs = getComputedStyle(note);
    const top = note.getBoundingClientRect().top, from = parseFloat(cs.top) + (parseFloat(cs.marginTop) || 0);
    const tops = gaps.map((gap) => from + gap.getBoundingClientRect().bottom - top);
    note.style.clipPath = 'none';
    gaps.reverse().forEach((gap, i) => {
      const rest = note.cloneNode(false) as HTMLElement;
      range.setStartAfter(gap);
      range.setEnd(note, note.childNodes.length);
      rest.append(range.extractContents());
      gap.remove();
      Object.assign(rest.dataset, { notePageFirst: 'true', noteGoesOn: '' });
      rest.style.cssText += `;top:${tops[gaps.length - 1 - i]}px;margin-top:0;padding-top:0;border-top:0;text-indent:0`;
      note.after(rest);
      note.style.cssText += ';padding-bottom:0;border-bottom:0';
    });
  }
}

// html2canvas draws no column-rule, so a section's line between its columns becomes a
// gradient strip in its background, between each two columns holding something, as tall as
// the columns (the rule's own extent). Every box is read before the first one changes.
function materializeColumnRules(root: HTMLElement): void {
  const rules = Array.from(root.querySelectorAll<HTMLElement>('.tiptap .columns-node')).flatMap((sec) => {
    const cs = getComputedStyle(sec);
    const n = parseInt(cs.columnCount, 10), width = parseFloat(cs.columnRuleWidth);
    if (!(n > 1) || cs.columnRuleStyle === 'none' || !(width > 0)) return [];
    const r = sec.getBoundingClientRect();
    const left = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
    const top = parseFloat(cs.paddingTop);
    const inner = sec.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const height = sec.clientHeight - top - parseFloat(cs.paddingBottom);
    const gap = parseFloat(cs.columnGap) || 0;
    const col = (inner - (n - 1) * gap) / n;
    // The last column holding a line: a block's own rects are one per column in some engines only.
    const range = document.createRange();
    range.selectNodeContents(sec);
    let used = 0;
    for (const cr of Array.from(range.getClientRects())) {
      if (cr.width > 0 && cr.height > 0) used = Math.max(used, Math.min(n - 1, Math.floor((cr.left - left + gap / 2) / (col + gap))));
    }
    if (!used || !(height > 0)) return [];
    const xs = Array.from({ length: used }, (_, i) => parseFloat(cs.paddingLeft) + (i + 1) * col + (i + 0.5) * gap - width / 2);
    const own = cs.backgroundImage === 'none' ? null : [cs.backgroundImage, cs.backgroundPosition, cs.backgroundSize, cs.backgroundRepeat];
    const line = `linear-gradient(${cs.columnRuleColor}, ${cs.columnRuleColor})`;
    return [{ sec, own, layers: [xs.map(() => line), xs.map((x) => `${x}px ${top}px`), xs.map(() => `${width}px ${height}px`), xs.map(() => 'no-repeat')] }];
  });
  for (const { sec, own, layers } of rules) {
    (['backgroundImage', 'backgroundPosition', 'backgroundSize', 'backgroundRepeat'] as const)
      .forEach((prop, i) => { sec.style[prop] = [...layers[i], ...(own ? [own[i]] : [])].join(', '); });
  }
}

// html2canvas draws an <svg> as a picture of its own markup, computed style included, in its
// turned bounding box, and then applies its turn and opacity once more: the watermark came out
// at twice its angle and half its strength. An HTML wrapper takes both, which it applies once.
function unturnSvgs(root: HTMLElement): void {
  const turned = Array.from(root.querySelectorAll<SVGSVGElement>('svg')).flatMap((svg) => {
    if (svg.parentElement?.closest('svg')) return [];
    const cs = getComputedStyle(svg);
    const turn = cs.transform && cs.transform !== 'none';
    return turn || parseFloat(cs.opacity) < 1
      ? [{ svg, css: `transform:${cs.transform}; transform-origin:${cs.transformOrigin}; opacity:${cs.opacity}; vertical-align:${cs.verticalAlign}` }] : [];
  });
  for (const { svg, css } of turned) {
    const wrap = document.createElement('span');
    wrap.style.cssText = `display:inline-block; ${css}`;
    svg.replaceWith(wrap);
    wrap.appendChild(svg);
    svg.style.transform = 'none';
    svg.style.opacity = '1';
    svg.style.display = 'block';
  }
}

// html2canvas draws text with the canvas, which has no font-feature-settings: each run that
// sets some puts a face with them built in before its family (`featureFace`). The copy's
// layout keeps the property, so its text sits where the page's does. The family goes on in
// html2canvas's copy only (`data-feature-family`, `bakedFamilies`): Chromium's canvas draws
// such a face without its features once the page has laid it out with the same
// font-feature-settings. The copy's frame does not know the face and lays out with the
// family behind it.
async function bakeFeatures(root: HTMLElement): Promise<void> {
  const drawn = new Map<Element, { key: string; baked: boolean }>();
  const keyOf = (cs: CSSStyleDeclaration) => `${cs.fontFeatureSettings}|${cs.fontFamily}|${cs.fontWeight}|${cs.fontStyle}`;
  for (const el of [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))]) {
    const cs = getComputedStyle(el), key = keyOf(cs);
    const up = el.parentElement ? drawn.get(el.parentElement) : undefined;
    if (up?.key === key) { drawn.set(el, up); continue; }
    const on = !!cs.fontFeatureSettings && cs.fontFeatureSettings !== 'normal';
    const family = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    const name = on ? await featureFace(family, Number(cs.fontWeight) >= 600, cs.fontStyle !== 'normal', cs.fontFeatureSettings) : null;
    // Under a baked family, an element with one of its own takes the plain one back.
    if (name) el.dataset.featureFamily = `"${name}", ${cs.fontFamily}`;
    else if (up?.baked) el.dataset.featureFamily = cs.fontFamily;
    drawn.set(el, { key, baked: !!name });
  }
}

const bakedFamilies = (doc: Document) => {
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('[data-feature-family]'))) el.style.fontFamily = el.dataset.featureFamily!;
  plainColors(doc);
  plainEmphasis(doc);
};

// An emphasis mark is a radial gradient (editor.css), which html2canvas draws at half its stops
// (it takes them as parts of the diameter) and at a calc() centre's other coordinate. In its
// copy each mark's stops are doubled and its centre resolved against the span's width.
function plainEmphasis(doc: Document): void {
  const view = doc.defaultView;
  if (!view) return;
  const split = (s: string) => {
    const out: string[] = [];
    let depth = 0, from = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') depth--;
      else if (s[i] === ',' && !depth) { out.push(s.slice(from, i).trim()); from = i + 1; }
    }
    return [...out, s.slice(from).trim()];
  };
  const memo = new Map<string, string>();
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>('.em-ch'))) {
    const image = view.getComputedStyle(el).backgroundImage;
    if (!image.includes('radial-gradient(')) continue;
    const width = el.getBoundingClientRect().width;
    const key = `${width}|${image}`;
    let plain = memo.get(key);
    if (plain === undefined) {
      plain = split(image).map((layer) => {
        const m = /^radial-gradient\((.*)\)$/s.exec(layer);
        if (!m) return layer;
        const [shape, ...stops] = split(m[1]);
        const at = shape.replace(/calc\(\s*50%\s*([+-])\s*([\d.e+-]+)px\s*\)/g,
          (_, sign: string, px: string) => `${width / 2 + (sign === '-' ? -1 : 1) * parseFloat(px)}px`);
        const doubled = stops.map((s) => s.replace(/([\d.e+-]+)px\s*$/, (_, px: string) => `${2 * parseFloat(px)}px`));
        return `radial-gradient(${[at, ...doubled].join(', ')})`;
      }).join(', ');
      memo.set(key, plain);
    }
    el.style.setProperty('background-image', plain, 'important');
  }
}

// html2canvas parses only rgb(), hsl(), hex and names, and throws on anything else, so a
// computed `color(srgb …)` (what `color-mix()` resolves to: comment tints) or a lab/lch/oklab
// colour failed the whole export. In html2canvas's copy each becomes the rgba() it stands for.
const COLOR_PROPS = ['color', 'background-color', 'background-image', 'border-top-color', 'border-right-color', 'border-bottom-color',
  'border-left-color', 'outline-color', 'text-decoration-color', 'column-rule-color', 'box-shadow', 'text-shadow', 'fill', 'stroke'];
const FOREIGN_COLOR = /\b(?:color|oklch|oklab|lab|lch|hwb)\([^()]*\)/g;
export function plainColors(doc: Document): void {
  const view = doc.defaultView;
  if (!view) return;
  let ctx: CanvasRenderingContext2D | null | undefined;
  const rgba = (c: string): string => {
    const srgb = /^color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)(?:\s*\/\s*([\d.e+-]+%?))?\)$/.exec(c);
    if (srgb) {
      const ch = (v: string) => Math.round(Math.min(1, Math.max(0, parseFloat(v))) * 255);
      const a = srgb[4] === undefined ? 1 : srgb[4].endsWith('%') ? parseFloat(srgb[4]) / 100 : parseFloat(srgb[4]);
      return `rgba(${ch(srgb[1])}, ${ch(srgb[2])}, ${ch(srgb[3])}, ${+a.toFixed(4)})`;
    }
    // Any other space: the canvas draws one pixel of it and that pixel is the colour.
    ctx ??= doc.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!ctx) return 'rgba(0, 0, 0, 0)';
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(4)})`;
  };
  for (const el of Array.from(doc.querySelectorAll<HTMLElement | SVGElement>('*'))) {
    const cs = view.getComputedStyle(el);
    for (const prop of COLOR_PROPS) {
      const v = cs.getPropertyValue(prop);
      if (v && FOREIGN_COLOR.test(v)) el.style.setProperty(prop, v.replace(FOREIGN_COLOR, rgba), 'important');
      FOREIGN_COLOR.lastIndex = 0;
    }
  }
}

// html2canvas copies the page into an about:blank frame, which inherits the page's policy
// anyway; a copied CSP <meta> there makes Firefox take 'self' as about:blank's own origin and
// refuse the app's stylesheet, so the copy would come out unstyled.
const policyMeta = (el: Element) => el instanceof HTMLMetaElement && el.httpEquiv.toLowerCase() === 'content-security-policy';

// Device px a strip of pages may be tall: one canvas for a whole long document exceeds
// every engine's limit and comes out blank (Firefox caps a side at 32767).
const STRIP_PX = 32000;

// The live .paper's pages as JPEGs, rastered off screen at scale 1 in strips of pages,
// each cropped from its own sheet (`PageBox`: a section's paper makes pages differ); the
// caller invokes cleanup() once done reading `clone`. `scale` = oversampling (2 ≈ 192 dpi).
export async function renderPages(opts: PdfOptions, scale = 2): Promise<{
  images: Blob[]; clone: HTMLElement; boxes: PageBox[]; pagesOut: number[]; scale: number; cleanup: () => void;
}> {
  const paper = opts.source.closest('.paper') as HTMLElement | null;
  if (!paper) throw new Error('paper element not found');
  const { pageW, pageH } = pageDims(opts.pageFormat ?? 'A4', opts.orientation ?? 'portrait');
  const given = opts.pages?.length ? opts.pages : null;
  const paperW = given ? Math.max(...given.map((b) => b.left + b.width)) : pageW;

  // The header/footer layer draws a window of pages; the capture takes them all.
  allPagesDrawn.on = true;
  await tick();
  const { holder, clone, style } = buildClone(paper, paperW, opts.printMarkup !== false, opts.hiddenText);
  allPagesDrawn.on = false;
  document.head.appendChild(style);
  document.body.appendChild(holder);
  const strip = holder.cloneNode(false) as HTMLElement;
  const cleanup = () => { holder.remove(); strip.remove(); style.remove(); };
  let encoder: ReturnType<typeof pageEncoder> | undefined;

  try {
    await document.fonts.ready;
    const turnText = levelTurned(clone);
    materializeListMarkers(clone);
    materializeOutlineLabels(clone);
    materializeColumnRules(clone);
    partNotes(clone);
    unturnSvgs(clone);
    await bakeFormulas(clone, scale);
    turnText();
    // html2canvas draws no CSS filter: a picture's colour mode and levels go into its pixels.
    await Promise.all(Array.from(clone.querySelectorAll<HTMLImageElement>('.image-node img'))
      .filter((img) => img.style.filter && img.style.filter !== 'none').map((img) => bakeFilter(img, img.style.filter)));
    await Promise.all(Array.from(clone.querySelectorAll<HTMLElement>('.image-look')).map(bakePicture));
    // A drawn shape's shadow is a drop-shadow filter on its turning box: into pixels too.
    await Promise.all(Array.from(clone.querySelectorAll<HTMLElement>('.textbox-rotor'))
      .filter((r) => r.style.filter.includes('drop-shadow')).map(bakeShapeShadow));
    // Nothing hidden paints, yet html2canvas clones and parses it: the editing handles
    // alone can be a third of a picture-heavy document's elements.
    Array.from(clone.querySelectorAll('*'))
      .filter((el) => el instanceof HTMLElement && el.tagName !== 'STYLE' && getComputedStyle(el).display === 'none')
      .forEach((el) => el.remove());
    const boxes = given ?? uniformBoxes(
      Math.max(1, opts.numPages ?? Math.round((clone.offsetHeight + PAGE_GAP) / (pageH + PAGE_GAP))), pageW, pageH);
    const want = opts.range?.filter((i) => i >= 0 && i < boxes.length) ?? boxes.map((_, i) => i);
    if (!want.length) throw new Error('no page in the range');
    const pages = want.length;
    const tallest = Math.max(...boxes.map((b) => b.height));
    const parts = measureParts(clone);
    const perStrip = Math.max(1, Math.floor(STRIP_PX / ((tallest + PAGE_GAP) * scale)));
    const html2canvas = (await import('html2canvas')).default;
    opts.onProgress?.(0);
    // Encoded off the main thread where the engine can, while the next strip renders.
    encoder = pageEncoder();
    const images: Promise<Blob>[] = [];
    let encoded = 0;
    document.body.appendChild(strip);
    // A strip spans at most perStrip sheets, from its first wanted page to its last.
    for (let at = 0; at < pages;) {
      const first = want[at];
      let end = at + 1;
      while (end < pages && want[end] - first < perStrip) end++;
      const top = boxes[first].top;
      const last = boxes[want[end - 1]];
      const bottom = last.top + last.height;
      strip.replaceChildren(pdfStrip(clone, parts, top - tallest / 2, bottom + PAGE_GAP + tallest / 2));
      alignStrip(strip.firstElementChild as HTMLElement);
      await bakeFeatures(strip);
      const canvas = await html2canvas(strip.firstElementChild as HTMLElement, {
        scale,
        backgroundColor: '#ffffff',
        y: top,
        width: paperW,
        height: bottom - top,
        windowWidth: paperW,
        logging: false,
        onclone: bakedFamilies,
        // Only the strip: the live editor and the full copy would be cloned for nothing.
        ignoreElements: (el) => policyMeta(el) || !(strip.contains(el) || el.contains(strip) || document.head.contains(el)),
      });
      for (const i of want.slice(at, end)) {
        images.push(encoder.crop(canvas, { ...boxes[i], top: boxes[i].top - top }, scale).then((b) => {
          opts.onProgress?.(++encoded / pages);
          return b;
        }));
      }
      at = end;
    }
    strip.remove();
    return { images: await Promise.all(images), clone, boxes, pagesOut: want, scale, cleanup };
  } catch (err) {
    cleanup();
    throw err;
  } finally {
    encoder?.close();
  }
}

// Every page alike, one below the other: the sheets of a caller without the editor's boxes.
function uniformBoxes(n: number, pageW: number, pageH: number): PageBox[] {
  return Array.from({ length: n }, (_, i) => ({ top: i * (pageH + PAGE_GAP), left: 0, width: pageW, height: pageH, section: 0 }));
}

interface Part { top: number; bottom: number; absolute: boolean }

// What a strip may drop: the text flow's blocks and the page layers' children, by their
// extent in paper px. Counters no longer reach across blocks: every label is text by now.
function measureParts(paper: HTMLElement): Part[] {
  const base = paper.getBoundingClientRect().top;
  return partsOf(paper).map((el) => {
    const r = el.getBoundingClientRect();
    const position = getComputedStyle(el).position;
    return { top: r.top - base, bottom: r.bottom - base, absolute: position === 'absolute' || position === 'fixed' };
  });
}

function partsOf(paper: HTMLElement): HTMLElement[] {
  const flow = paper.querySelector('.tiptap') as HTMLElement;
  const layers = Array.from(paper.children).filter((c) => !c.contains(flow));
  return [...Array.from(flow.children), ...layers.flatMap((l) => Array.from(l.children))] as HTMLElement[];
}

// A copy of the paper holding only what reaches into [top, bottom]: html2canvas copies the
// style of every element it clones, so a strip must not carry the whole document.
function pdfStrip(paper: HTMLElement, parts: Part[], top: number, bottom: number): HTMLElement {
  const flow = paper.querySelector('.tiptap') as HTMLElement;
  const els = partsOf(paper);
  const keep = new Set<Node>();
  let first = -1;
  parts.forEach((p, i) => {
    const el = els[i];
    if (p.bottom >= top && p.top <= bottom) {
      keep.add(el);
      if (first < 0 && el.parentElement === flow) first = i;
    } else if (!(el.parentElement === flow || p.absolute)) {
      keep.add(el);
    }
  });
  const holders = new Set<Node | null>(els.map((el) => el.parentElement));
  const base = paper.getBoundingClientRect().top;
  keepPlaced(paper, holders, keep, (el) => {
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.bottom - base >= top && r.top - base <= bottom;
  });
  return stripOf(paper, holders, keep, first < 0 ? null : els[first], first < 0 ? 0 : parts[first].top);
}

// Page JPEGs in a few workers, so encoding runs beside the next strip's render; an engine
// without OffscreenCanvas crops and encodes on the main thread.
function pageEncoder() {
  const n = typeof OffscreenCanvas === 'undefined' ? 0 : Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  const workers = Array.from({ length: n }, () => new Worker(new URL('./pageWorker.ts', import.meta.url), { type: 'module' }));
  const pending = new Map<number, { resolve: (b: Blob) => void; reject: (e: unknown) => void }>();
  for (const w of workers) {
    w.onmessage = (e: MessageEvent<{ id: number; blob: Blob }>) => {
      pending.get(e.data.id)?.resolve(e.data.blob);
      pending.delete(e.data.id);
    };
    w.onerror = (e) => {
      pending.forEach((p) => p.reject(new Error(`page encoder failed: ${e.message}`)));
      pending.clear();
    };
  }
  let next = 0;
  return {
    crop(canvas: HTMLCanvasElement, box: PageBox, scale: number): Promise<Blob> {
      if (!n) return cropPage(canvas, box, scale);
      const id = next++;
      return createImageBitmap(canvas, Math.round(box.left * scale), Math.round(box.top * scale),
        Math.round(box.width * scale), Math.round(box.height * scale))
        .then((bitmap) => new Promise<Blob>((resolve, reject) => {
          pending.set(id, { resolve, reject });
          workers[id % n].postMessage({ id, bitmap }, [bitmap]);
        }));
    },
    close: () => workers.forEach((w) => w.terminate()),
  };
}

// Crop one page's sheet out of a strip; `box` is in strip px.
function cropPage(canvas: HTMLCanvasElement, box: PageBox, scale: number): Promise<Blob> {
  const tmp = document.createElement('canvas');
  tmp.width = Math.round(box.width * scale);
  tmp.height = Math.round(box.height * scale);
  const ctx = tmp.getContext('2d')!;
  // JPEG (DCTDecode) keeps the file small; q0.92 @2× scale stays visually crisp.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tmp.width, tmp.height);
  ctx.drawImage(canvas, box.left * scale, box.top * scale, box.width * scale, box.height * scale,
    0, 0, box.width * scale, box.height * scale);
  return new Promise((resolve, reject) => tmp.toBlob(
    (b) => (b ? resolve(b) : reject(new Error('page image could not be encoded'))), 'image/jpeg', 0.92));
}

// The page each comment sits on. Only the raster paths can say: they print the editor's
// own pagination, while the vector path re-paginates in the browser.
function withAnchorPages(list: PrintedComment[], source: HTMLElement, boxes: PageBox[]): PrintedComment[] {
  const base = source.getBoundingClientRect();
  const scale = drawnZoom(source);
  return list.map((c) => {
    const el = source.querySelector(`[data-comment="${CSS.escape(c.id)}"]`);
    if (!el) return c;
    const top = (el.getBoundingClientRect().top - base.top) / scale;
    return { ...c, page: Math.max(1, boxes.filter((b) => b.top <= top).length) };
  });
}

// The comment list as whole extra pages. The live .paper is an already paginated
// layout the list cannot flow into, so it is laid out and rastered on its own; a page
// starts at an entry boundary, because a raster sliced mid-line cuts the text in half.
async function renderCommentPages(
  opts: PdfOptions, list: PrintedComment[], pageW: number, pageH: number, scale: number,
): Promise<{ images: string[]; runs: Run[][] }> {
  const cs = getComputedStyle(opts.source);
  // .tiptap's padding is the page margins; PdfOptions carries the live DOM, not them.
  const [mT, mR, mB, mL] = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat);
  const contentW = Math.max(50, pageW - mL - mR);
  const usableH = Math.max(50, pageH - mT - mB);

  const holder = document.createElement('div');
  holder.setAttribute('data-pdf-export', '');
  holder.style.cssText = `position:fixed; left:-100000px; top:0; width:${contentW}px; background:#fff; color:#000; --color-page-text:#000;`;
  holder.innerHTML = `<style>${reviewPrintCss()}\n.comment-list { break-before: auto; }</style>`
    + commentListHtml(list, opts.commentLabels ?? DEFAULT_COMMENT_LABELS);
  document.body.appendChild(holder);
  try {
    await document.fonts.ready;
    const starts = [0];
    for (const li of Array.from(holder.querySelectorAll('li')) as HTMLElement[]) {
      if (li.offsetTop + li.offsetHeight - starts[starts.length - 1] > usableH) starts.push(li.offsetTop);
    }
    const total = holder.scrollHeight;
    const html2canvas = (await import('html2canvas')).default;
    const canvas = await html2canvas(holder, {
      scale, backgroundColor: '#ffffff', width: contentW, height: total, windowWidth: contentW, logging: false,
      ignoreElements: policyMeta, onclone: plainColors,
    });
    const all = collectRuns(holder);
    const images: string[] = [];
    const runs: Run[][] = [];
    for (const start of starts) {
      const tmp = document.createElement('canvas');
      tmp.width = Math.round(pageW * scale);
      tmp.height = Math.round(pageH * scale);
      const ctx = tmp.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, tmp.width, tmp.height);
      const h = Math.min(usableH, total - start);
      ctx.drawImage(canvas, 0, start * scale, contentW * scale, h * scale,
        mL * scale, mT * scale, contentW * scale, h * scale);
      images.push(tmp.toDataURL('image/jpeg', 0.92));
      runs.push(all.filter((r) => r.y >= start && r.y < start + usableH)
        .map((r) => ({ ...r, x: r.x + mL, y: r.y - start + mT })));
    }
    return { images, runs };
  } finally {
    holder.remove();
  }
}

const TEXT_BLOCKS = `p, ${HEADING_TAGS}`;
const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();

// A heading's words as the contents and the navigator take them (`blockText`): no note
// anchor's number, no hidden text. From the document node where the live editor has one
// (`live`, the editor's own headings in the order the copy has them), else from the markup.
function headingWords(h: HTMLElement, node?: PMNode | null): string {
  if (node?.type.name === 'heading') return squash(blockText(node));
  let out = '';
  const walk = (n: Node) => {
    if (n instanceof Element && (n.hasAttribute('data-note-ref') || n.getAttribute('data-hidden') === 'true')) return;
    if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? '';
    n.childNodes.forEach(walk);
  };
  walk(h);
  return squash(out);
}

// The document node behind each of the live editor's elements `sel` finds, for the copy's same ones.
function liveNodes(source: HTMLElement | null, copy: HTMLElement[], sel = HEADING_TAGS): (PMNode | null)[] {
  const live = Array.from(source?.querySelectorAll<HTMLElement>(sel) ?? []);
  if (live.length !== copy.length) return copy.map(() => null);
  return live.map((el) => (el as HTMLElement & { pmViewDesc?: { node?: PMNode } }).pmViewDesc?.node ?? null);
}

// Bookmarks from the body's headings and the links of every page, located in the page copy
// the raster comes from. `out` maps a sheet to its page in the file; a target on a page
// left out of the range takes no link.
function collectNav(clone: HTMLElement, source: HTMLElement, boxes: PageBox[], out: Map<number, number>, bookmarks: boolean): { outline: PdfOutlineItem[]; links: PdfLink[] } {
  const base = clone.getBoundingClientRect();
  const spot = (x: number, y: number): (PdfSpot & { x: number; sheet: number }) | null => {
    const sheet = boxes.findIndex((b) => y >= b.top - 1 && y < b.top + b.height && x >= b.left - 1 && x < b.left + b.width);
    const page = out.get(sheet);
    return page === undefined ? null : { page, sheet, x: (x - boxes[sheet].left) * PT, y: Math.max(0, y - boxes[sheet].top) * PT };
  };
  const at = (el: Element) => {
    const r = el.getBoundingClientRect();
    return spot(r.left - base.left + 1, r.top - base.top + 1);
  };
  const flow = clone.querySelector('.tiptap');
  const every = Array.from(flow?.querySelectorAll<HTMLElement>(HEADING_TAGS) ?? []);
  const nodes = liveNodes(source, every);
  const heads = every
    .map((h, i) => ({ h, text: headingWords(h, nodes[i]) }))
    .filter(({ h, text }) => !h.closest('[data-toc], [data-page-break-spacer]') && text)
    .map(({ h, text }) => {
      let label = '';
      try { label = JSON.parse(h.style.getPropertyValue('--pdf-outline') || '""'); } catch { /* none */ }
      return { el: h, text, title: squash(`${label} ${text}`), level: Number(h.tagName.slice(1)) };
    });
  const outline: PdfOutlineItem[] = [];
  if (bookmarks) {
    for (const h of heads) {
      const s = at(h.el);
      if (s) outline.push({ title: h.title, level: h.level, page: s.page, y: s.y });
    }
  }

  const links: PdfLink[] = [];
  const linkOver = (el: Element, target: { url?: string; dest?: PdfSpot } | null) => {
    if (!target) return;
    for (const r of Array.from(el.getClientRects())) {
      if (r.width <= 0 || r.height <= 0) continue;
      const s = spot(r.left - base.left, r.top - base.top + r.height / 2);
      if (!s) continue;
      const top = (r.top - base.top - boxes[s.sheet].top) * PT;
      links.push({ page: s.page, rect: [s.x, top, r.width * PT, r.height * PT], ...target });
    }
  };
  const toEl = (el: Element | null | undefined) => {
    const s = el ? at(el) : null;
    return s ? { dest: { page: s.page, y: s.y } } : null;
  };
  const byAttr = (attr: string, value: string) => clone.querySelector(`[${attr}="${CSS.escape(value)}"]`);
  for (const a of Array.from(clone.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) linkOver(a, toEl(byAttr('data-bookmark', safeDecode(href.slice(1)))));
    else if (/^(https?|mailto|ftp|tel|file):/i.test(href)) linkOver(a, { url: href });
  }
  for (const ref of Array.from(clone.querySelectorAll<HTMLElement>('[data-cross-ref]'))) {
    if (ref.dataset.refLink === 'false') continue;
    const name = ref.dataset.crossRef ?? '';
    linkOver(ref, toEl(ref.dataset.refKind === 'note' ? byAttr('data-note-ref', name) : byAttr('data-bookmark', name)));
  }
  // A note's anchor leads to its text.
  for (const anchor of Array.from(clone.querySelectorAll<HTMLElement>('[data-note-ref]'))) {
    linkOver(anchor, toEl(byAttr('data-note-id', anchor.dataset.noteRef ?? '')));
  }
  // The row of a contents or a list of captions leads to what it lists.
  const tocs = Array.from(flow?.querySelectorAll<HTMLElement>('[data-toc]') ?? []), indexes = liveNodes(source, tocs, '[data-toc]');
  if (indexes.some(Boolean)) {
    const lines = Array.from(flow!.querySelectorAll<HTMLElement>(TEXT_BLOCKS)), behind = liveNodes(source, lines, TEXT_BLOCKS);
    const blocks = lines.flatMap((el, i) => (behind[i]?.isTextblock ? [{ el, json: behind[i]!.toJSON() }] : []));
    tocs.forEach((toc, i) => {
      const at = indexes[i] ? rowBlocks(indexes[i]!.toJSON(), blocks.map((b) => b.json), styleSheet()) : [];
      toc.querySelectorAll('.toc-entry').forEach((row, k) => linkOver(row, toEl(blocks[at[k]]?.el)));
    });
  }
  return { outline, links };
}

// A plain download, as the export runs long past the click that could open a save picker.
function downloadBytes(bytes: ArrayBuffer, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function safeDecode(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

// Render the document to its pages (raster + invisible text) and download the PDF, or
// return its bytes with `toBytes`.
export async function exportPdf(opts: PdfOptions): Promise<ArrayBuffer | undefined> {
  const { images, clone, boxes, pagesOut, scale, cleanup } = await renderPages(opts);
  // The comment list follows the last page, on its paper, when the whole document goes out.
  const end = boxes[boxes.length - 1];
  try {
    const runs = collectRuns(clone);
    const nav = collectNav(clone, opts.source, boxes, new Map(pagesOut.map((sheet, i) => [sheet, i])), opts.bookmarks !== false);
    const comments = opts.printMarkup === false || pagesOut.length < boxes.length
      ? [] : withAnchorPages(printedComments(opts.source), opts.source, boxes);
    const extra = comments.length
      ? await renderCommentPages(opts, comments, end.width, end.height, scale)
      : { images: [], runs: [] };
    const { jsPDF } = await import('jspdf');
    // Each page its own sheet; the orientation follows it, since jsPDF swaps the sides of
    // a format that disagrees with the orientation it is given.
    const fmt = (b: PageBox): [number, number] => [b.width * PT, b.height * PT];
    const add = (doc: InstanceType<typeof jsPDF>, b: PageBox) =>
      doc.addPage(fmt(b), b.width > b.height ? 'l' : 'p');
    // compress: Flate the streams (e.g. the text layer); page images are JPEG.
    const firstBox = boxes[pagesOut[0]];
    const doc = new jsPDF({ unit: 'pt', format: fmt(firstBox), orientation: firstBox.width > firstBox.height ? 'l' : 'p', compress: true });

    // Invisible selectable text for each page, added to the finished file (pdfTextLayer.ts).
    const layer: TextRun[][] = [];
    const textRun = (r: Run, left: number, top: number): TextRun =>
      ({ str: r.str, x: (r.x - left) * PT, y: (r.y - top) * PT, w: r.w * PT, size: Math.max(1, r.h * PT), rtl: r.rtl, turn: r.turn });
    for (let i = 0; i < pagesOut.length; i++) {
      const b = boxes[pagesOut[i]];
      if (i > 0) add(doc, b);
      doc.addImage(new Uint8Array(await images[i].arrayBuffer()), 'JPEG', 0, 0, b.width * PT, b.height * PT);
      const top = b.top, bottom = b.top + b.height;
      layer.push(runs.filter((r) => r.y >= top && r.y < bottom - 1).map((r) => textRun(r, b.left, top)));
    }

    for (let i = 0; i < extra.images.length; i++) {
      add(doc, end);
      doc.addImage(extra.images[i], 'JPEG', 0, 0, end.width * PT, end.height * PT);
      layer.push(extra.runs[i].map((r) => textRun(r, 0, 0)));
    }

    const title = (opts.fileName ?? deriveFilename(opts.json)).replace(/\.(odt|docx|pdf)$/i, '');
    doc.setProperties({ creator: 'edentext' });
    const info = { ...opts.info, title: opts.info?.title?.trim() || title };
    let bytes = addTextLayer(new Uint8Array(doc.output('arraybuffer')), layer);
    bytes = addPdfNavigation(bytes, { ...nav, info });
    if (opts.pdfa) bytes = makePdfA(bytes, info);
    const buffer = bytes.slice().buffer;
    if (opts.toBytes) return buffer;
    // Test seam: the smoke test takes the bytes here — capturing the real download
    // hangs in headless Chromium (docs/headless-testing.md).
    const sink = (window as { __edentextPdfSink?: (bytes: ArrayBuffer) => void }).__edentextPdfSink;
    if (sink) sink(buffer);
    else downloadBytes(buffer, title + '.pdf');
  } finally {
    cleanup();
  }
}

/** The named styles that hide their text, for a copy that prints hidden text. */
export function hidingStyles(): { paragraph: string[]; character: string[] } {
  const sheet = styleSheet();
  const hiding = (names: string[], family: 'paragraph' | 'character') =>
    names.filter((n) => resolveStyle(sheet, n, family).text.hidden === true);
  return {
    paragraph: hiding(Object.keys(sheet.paragraph), 'paragraph'),
    character: hiding(Object.keys(sheet.character ?? {}), 'character'),
  };
}

/** How File ▸ Print lays the chosen pages out (`printLayout.ts`). */
export interface PrintSheets {
  perSheet?: PerSheet;
  /** The stack comes out last sheet first. */
  reverse?: boolean;
  grayscale?: boolean;
}

// Raster the document to its pages exactly as the editor renders them (tables, header/
// footer, band masks included) and open the browser's print dialog — print or "Save as
// PDF". Unlike the vector path it never re-paginates, so tables print intact. `range`
// picks the pages; the comment list follows only a print of every page. `printTo` sends the
// page elsewhere (the desktop app's printer) instead of the browser's dialog.
export async function printRaster(opts: PdfOptions & { onError?: (err: unknown) => void; sheets?: PrintSheets; printTo?: (html: string) => Promise<void> }): Promise<void> {
  // scale 3 (~288 dpi) for print: near typical printer resolution, sharper on paper
  // than the download's scale-2 raster — at no cost for printing (no file is kept).
  const { images, boxes, pagesOut, scale, cleanup } = await renderPages(opts, 3);
  cleanup();
  const urls = images.map((b) => URL.createObjectURL(b));
  let imgs = urls;
  const pages = pagesOut.map((i) => boxes[i]);
  const end = boxes[boxes.length - 1];
  const comments = opts.printMarkup === false || pagesOut.length < boxes.length
    ? [] : withAnchorPages(printedComments(opts.source), opts.source, boxes);
  if (comments.length) {
    const extra = (await renderCommentPages(opts, comments, end.width, end.height, scale)).images;
    imgs = imgs.concat(extra);
    pages.push(...extra.map(() => end));
  }

  const title = (opts.fileName ?? deriveFilename(opts.json)).replace(/\.(odt|pdf)$/i, '');
  const perSheet = opts.sheets?.perSheet ?? 1;
  const groups = sheetGroups(imgs.length, perSheet, opts.sheets?.reverse ?? false);
  // Several pages to a sheet: the sheet is the first page's paper, each page fitted into its cell.
  const multi = perSheet > 1 ? sheetLayout(pages[0], perSheet) : null;
  const sheets = groups.map((g) => multi ?? pages[g[0]]);
  // Each paper size is a named page: a sheet takes its own (`page`), which needs a
  // print engine with named pages (Chromium); others print every sheet on the first one.
  // Explicit cm sizes work for any format; explicit pt dims pin one sheet a page.
  const sizeOf = (b: { width: number; height: number }) => `${b.width / PX_PER_CM}cm ${b.height / PX_PER_CM}cm`;
  const sizes = [...new Set(sheets.map(sizeOf))];
  const css = `
@page { size: ${sizes[0]}; margin: 0; }
${sizes.map((size, i) => `@page sheet${i} { size: ${size}; margin: 0; }`).join('\n')}
/* As high as its text: a page's height and the first block's space above would take a second sheet. */
html, body { height: auto; margin: 0; padding: 0; background: #fff; }
.pg { display: block; position: relative; overflow: hidden; break-after: page; page-break-after: always; }
.pg:last-child { break-after: auto; page-break-after: auto; }
div.pg img { position: absolute; display: block; }
${opts.sheets?.grayscale ? 'img { filter: grayscale(1); }' : ''}
`;
  const body = groups.map((g, k) => {
    const b = sheets[k];
    const frame = `page: sheet${sizes.indexOf(sizeOf(b))}; width: ${b.width * PT}pt; height: ${b.height * PT}pt`;
    if (!multi) return `<img class="pg" src="${imgs[g[0]]}" style="${frame}">`;
    const cells = g.map((i, c) => {
      const r = fitInCell(pages[i], multi.cells[c]);
      return `<img src="${imgs[i]}" style="left: ${r.x * PT}pt; top: ${r.y * PT}pt; width: ${r.width * PT}pt; height: ${r.height * PT}pt">`;
    }).join('');
    return `<div class="pg" style="${frame}">${cells}</div>`;
  }).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>` +
    `<style>${css}</style></head><body>${body}</body></html>`;
  const sink = printSink();
  if (sink) return sink(html);
  if (opts.printTo) {
    try { return await opts.printTo(html); } finally { urls.forEach((u) => URL.revokeObjectURL(u)); }
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed; right:0; bottom:0; width:0; height:0; border:0; visibility:hidden;';
  document.body.appendChild(iframe);

  const idoc = iframe.contentDocument!;
  idoc.open();
  idoc.write(html);
  idoc.close();

  const cleanupFrame = () => { iframe.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); };
  const run = async () => {
    // Decode the page images before printing, or the print output comes out blank.
    await Promise.all(Array.from(idoc.images).map((im) =>
      im.complete ? Promise.resolve() : new Promise((res) => { im.onload = im.onerror = () => res(null); })));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    iframe.contentWindow!.addEventListener('afterprint', cleanupFrame, { once: true });
    iframe.contentWindow!.focus();
    iframe.contentWindow!.print();
    setTimeout(cleanupFrame, 120000); // fallback if afterprint never fires
  };
  // The caller is long done: a failure here goes to it, not to the console alone.
  void run().catch((err) => { cleanupFrame(); opts.onError?.(err); });
}

// Vector path: native browser print. Crisp, tiny, fonts embedded by the browser. It
// paginates natively (clean table breaks); headers/footers become CSS @page margin
// boxes (basic text + page numbers; rich inline formatting isn't expressible there).

export interface PrintPdfOptions {
  /** Called when the print fails after the promise has settled, in the hidden frame. */
  onError?: (err: unknown) => void;
  /** What stands in the pages' top and bottom margins, SVG by page (`marginFrames`). */
  marginArt?: Map<number, string>;
  json: Json;
  fileName?: string; // document name (any extension); overrides the derived name
  margins: PageMargins;
  orientation: Orientation;
  pageFormat?: PageFormat;
  headerDoc: HfDoc;
  footerDoc: HfDoc;
  // First-page overrides, rendered via @page :first.
  headerFirstDoc?: HfDoc;
  footerFirstDoc?: HfDoc;
  differentFirstPage?: boolean;
  // Even-page overrides, rendered via @page :left
  // (in an LTR document left pages are the even ones), which :first still overrides.
  headerEvenDoc?: HfDoc;
  footerEvenDoc?: HfDoc;
  differentOddEven?: boolean;
  /** The sections past the first, each opened by a block carrying `sectionBreak`. */
  sections?: HfSet[];
  /** What the first section's first page has of its own, as a later one has on its set. */
  firstPage?: Pick<HfSet, 'marginsFirst' | 'distancesFirst'>;
  /** The document's direction; a section's own is on its set. */
  rtl?: boolean;
  /** Labels of the printed comment list; this module has no i18n of its own. */
  commentLabels?: CommentLabels;
  /** Whether the review markup prints at all (`storage/printMarkup`); default on. */
  printMarkup?: boolean;
  /** The display mode as `.paper` attributes (`storage/markup`): printed as seen. */
  markupAttrs?: string;
  /** The document's spacing model (`storage/spacingModel`), which the page's CSS reads. */
  spacingModel?: SpacingModel;
  /** Side rules stand outside the text's indent (`storage/rulesOutside`). */
  rulesOutside?: boolean;
  /** No space above the first block of a cell (`storage/spacingModel`, spacing at a start off). */
  flatStart?: boolean;
  /** A zone's text runs through the frames in it (`storage/zoneTextThrough`). */
  zoneTextThrough?: boolean;
  pageDecor?: PageDecor;
  hfDistances?: HfDistances;
  /** Bookmarks from the headings; only the desktop app's engine can make them (default on). */
  bookmarks?: boolean;
  /** Document properties and language: the browser takes the title and language only. */
  info?: PdfInfo;
}

// First-row column weights from table JSON (honours colspan); mirrors tableView.
function weightsFromRow(row: Json): (number | null)[] {
  const w: (number | null)[] = [];
  for (const cell of row?.content ?? []) {
    const colspan: number = cell.attrs?.colspan ?? 1;
    const cw: number[] | null = cell.attrs?.colwidth ?? null;
    for (let j = 0; j < colspan; j++) w.push(cw && cw[j] ? cw[j] : null);
  }
  return w;
}

// A text box is an inline node carrying blocks, and no <p> can hold those: the parser
// breaks the paragraph open around it, so the text after the box would print as a
// paragraph of its own. Give each box a paragraph of its own first — the split then
// leaves the box a block between two whole paragraphs, which is how it prints. A stand-in
// (`BOX_SPOT`) keeps its place in the line, where the box goes back (`placeFrames`).
export function hoistTextBoxes(json: Json): Json {
  const walk = (node: Json): Json => {
    if (!node?.content?.length) return node;
    const out: Json[] = [];
    for (const child of node.content) {
      const boxes = (child.content ?? []).filter((n: Json) => n.type === 'textBox');
      if (!boxes.length) { out.push(walk(child)); continue; }
      out.push({ ...child, content: child.content!.map((n: Json) => (n.type === 'textBox' ? { type: 'image', attrs: { src: BOX_SPOT } } : n)) });
      for (const b of boxes) out.push({ type: 'paragraph', content: [walk(b)] });
    }
    return { ...node, content: out };
  };
  return walk(json);
}

// JSON → clean HTML, re-inserting the percentage <colgroup>s the table node view
// builds at runtime but generateHTML omits (matches the editor's column widths).
// Every run a style hides carries the hidden attr itself, and every empty paragraph one
// hides a hidden mark: the page is static HTML, which no decoration reaches.
function bakeStyleHidden(n: Json): Json {
  if (!n || typeof n !== 'object') return n;
  if (n.type === 'paragraph' || n.type === 'heading') {
    const para = paraHides(n);
    if (!n.content?.length) return para && typeof n.attrs?.hiddenMark !== 'boolean' ? { ...n, attrs: { ...n.attrs, hiddenMark: true } } : n;
    return { ...n, content: n.content.map((c: Json) => {
      if (c.content) return bakeStyleHidden(c);
      const own = c.marks?.find((m: Json) => m.type === 'textStyle');
      if (c.type !== 'text' || typeof own?.attrs?.hidden === 'boolean' || !runHidden(c.marks, para)) return c;
      const marks = (c.marks ?? []).filter((m: Json) => m !== own);
      return { ...c, marks: [...marks, { type: 'textStyle', attrs: { ...own?.attrs, hidden: true } }] };
    }) };
  }
  return n.content ? { ...n, content: n.content.map(bakeStyleHidden) } : n;
}

// `spots` keeps each box's stand-in, for `placeFrames` to take.
export function buildBodyHtml(json: Json, sheet: StyleSheet = styleSheet(), spots = false): string {
  const host = document.createElement('div');
  // A group prints as its members placed on their own, as the static page has no group view.
  // What the page's decorations draw on the text goes in first, by the document's positions.
  const known = [...extensions, PrintLook], schema = getSchema(known);
  const doc = PMNode.fromJSON(schema, withoutEmptyMergeLines(json));
  const shown = linkIndexRows(hoistTextBoxes(bakeStyleHidden(withoutGroups(withLooks(doc, pageLooks(doc)).toJSON()))), sheet, true);
  host.innerHTML = generateHTML(shown, known);
  settleAtoms(host);
  nodeViewLooks(host, PMNode.fromJSON(schema, shown), sheet);
  markerLooks(host, doc, sheet);
  inkFills(host);
  // The two empty paragraphs the split above leaves around each box. A blank line the
  // reader wrote sits one further out, so immediate adjacency picks only the artifacts.
  for (const box of Array.from(host.querySelectorAll('div[data-textbox]'))) {
    for (const p of [box.previousElementSibling, box.nextElementSibling]) {
      if (p?.tagName === 'P' && !p.firstChild && !p.attributes.length) p.remove();
    }
  }
  const percents: number[][] = [], goesOn: boolean[] = [];
  (function walk(n: Json) {
    if (!n) return;
    if (n.type === 'table') {
      percents.push(columnPercents(weightsFromRow(n.content?.[0])));
      goesOn.push(!!n.attrs?.joinPrev);
    }
    for (const c of n.content ?? []) walk(c);
  })(json);
  host.querySelectorAll('table').forEach((table, i) => {
    // The stored widths only share out the text width (tableView.ts); a table wider than the
    // page would lose its last columns and shrink every page's print.
    if (/px$/.test(table.style.width)) table.style.width = '';
    table.style.minWidth = '';
    // A later part's first rows are not the ones it repeats (takePartHeads).
    if (goesOn[i]) table.removeAttribute('data-repeat-header');
    const cols = percents[i];
    if (!cols?.length) return;
    table.querySelector(':scope > colgroup')?.remove();
    const cg = document.createElement('colgroup');
    for (const p of cols) {
      const col = document.createElement('col');
      col.style.width = `${p}%`;
      cg.appendChild(col);
    }
    table.insertBefore(cg, table.firstChild);
  });
  host.querySelectorAll<HTMLTableElement>('table[data-repeat-header]').forEach(headRows);
  // A block of hidden text, or an empty one with a hidden mark, takes no line, as its
  // decoration does in the editor.
  host.querySelectorAll('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10').forEach((el) => {
    if (el.firstChild ? !showsText(el) : el.getAttribute('data-hidden-mark') === 'true') el.classList.add('pm-hidden-block');
  });
  host.querySelectorAll('li').forEach((li) => {
    const blocks = li.querySelectorAll('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10');
    if (blocks.length && [...blocks].every((b) => b.classList.contains('pm-hidden-block'))) li.classList.add('pm-hidden-item');
  });
  // A paragraph its condition hides, by the page's own reading of it (userFields.ts).
  host.querySelectorAll<HTMLElement>('[data-hidden-paragraph]').forEach((el) => {
    if (paragraphHidden({ condition: el.dataset.hiddenParagraph })) el.closest(`p, ${HEADING_TAGS}`)?.classList.add('pm-hidden-block');
  });
  // generateHTML omits ProseMirror's trailing <br>, so empty textblocks collapse to zero
  // height and blank lines vanish in print. Re-add a break so each keeps a line.
  host.querySelectorAll(TEXT_BLOCKS).forEach((el) => {
    if (!el.firstChild) el.appendChild(emptyLine());
  });
  if (!spots) dropBoxSpots(host);
  printTargets(host);
  return host.innerHTML;
}

// The rows a table repeats, as the head the print engine repeats. A cell reaching out of
// them would be cut there, so such a table keeps its rows as they are.
function headRows(table: HTMLTableElement): void {
  const rows = Array.from(table.rows), n = headerRowCount(table.dataset.repeatHeader, rows.length);
  if (!n || n === rows.length || rows.slice(0, n).some((r, i) => Array.from(r.cells).some((c) => i + c.rowSpan > n))) return;
  const head = document.createElement('thead');
  rows[0].parentElement!.before(head);
  head.append(...rows.slice(0, n));
}

// What node views and decorations draw on the page and generateHTML leaves out: each list's
// effective label, start and indent (`listStyleAttrs`, a named list style's too), what the
// lines around a cell take off its padding (`cellEdgeStyles`) and each formula's MathML. Serialized in document order, so the elements follow the nodes.
function nodeViewLooks(host: HTMLElement, doc: PMNode, sheet: StyleSheet): void {
  const decorated = new Map(listStyleAttrs(doc, sheet).map((d) => [d.node, d.attrs]));
  const lists: PMNode[] = [], formulas: PMNode[] = [], heads: (HeadingNumber | undefined)[] = [], pictures: PMNode[] = [];
  const numbers = headingNumbers(doc, sheet.outline);
  doc.descendants((n, pos) => {
    if (n.type.name === 'orderedList' || n.type.name === 'bulletList') lists.push(n);
    else if (n.type.name === 'formula') formulas.push(n);
    else if (n.type.name === 'image') pictures.push(n);
    else if (n.type.name === 'heading') heads.push(numbers.get(pos));
  });
  const listEls = Array.from(host.querySelectorAll<HTMLElement>('ol, ul'));
  if (listEls.length === lists.length) {
    listEls.forEach((el, i) => {
      for (const [k, v] of Object.entries(decorated.get(lists[i]) ?? {})) {
        el.setAttribute(k, k === 'style' && el.getAttribute('style') ? `${el.getAttribute('style')};${v}` : v);
      }
    });
  }
  const cellEls = Array.from(host.querySelectorAll<HTMLElement>('td, th')), edges = cellEdgeStyles(doc);
  if (cellEls.length === edges.length) cellEls.forEach((el, i) => {
    const own = el.getAttribute('style');
    if (edges[i]) el.setAttribute('style', own ? `${own};${edges[i]}` : edges[i]);
  });
  const headEls = Array.from(host.querySelectorAll<HTMLElement>(HEADING_TAGS));
  if (headEls.length === heads.length) headEls.forEach((el, i) => { if (heads[i]?.opened) el.style.setProperty(openedProperty(!!heads[i]!.boxed), heads[i]!.opened!); });
  const pictureEls = Array.from(host.querySelectorAll('img'));
  if (pictureEls.length === pictures.length) pictureEls.forEach((el, i) => {
    const a = pictures[i].attrs, look = drawnLook('image', a), raw = asDocxDrawing(a.docxDrawing);
    if (look.duotone) el.style.filter = [el.style.filter, duotoneCss(look.duotone)].filter(Boolean).join(' ');
    if (!raw || !(look.path || look.soft || look.glow)) return;
    const { geom, effect } = raw.s;
    el.dataset.dress = JSON.stringify({ width: a.width, height: a.height, rotation: a.rotation, border: a.border, shadow: a.shadow,
      docxDrawing: { d: raw.d, s: { ...(geom ? { geom } : {}), ...(effect ? { effect } : {}) } } });
  });
  const formulaEls = Array.from(host.querySelectorAll<HTMLElement>('span.formula[data-formula]'));
  if (formulaEls.length === formulas.length) formulaEls.forEach((el, i) => renderFormula(el, formulas[i].attrs));
}

// Each list label's own look, as the editor's decoration has it (listMarker.ts). Read off the
// document as it is: a box taken out of its line would count there as a picture.
function markerLooks(host: HTMLElement, doc: PMNode, sheet: StyleSheet): void {
  const items = listMarkerAttrs(doc, charStyleProps(sheet), sheet);
  const els = Array.from(host.querySelectorAll<HTMLElement>('li'));
  if (els.length !== items.length) return;
  els.forEach((el, i) => {
    const { style, class: cls } = items[i].attrs, own = el.getAttribute('style');
    el.setAttribute('style', own ? `${own};${style}` : style);
    if (cls) el.classList.add(...cls.split(' '));
  });
}

// A shape's outline, a line and WordArt's warped text are SVG layers its node view draws
// at the frame's live size and shape: each goes onto the box's copy, in document order as
// the body's node views stand, the plain text under a warp left out of sight.
function drawnShapes(host: HTMLElement): void {
  const live = Array.from(document.querySelectorAll('.paper .tiptap-host:not([data-split-pane]) > .tiptap .textbox-node'));
  const boxes = Array.from(host.querySelectorAll<HTMLElement>('div[data-textbox]'));
  if (live.length !== boxes.length) return;
  boxes.forEach((box, i) => {
    const layers = Array.from(live[i].querySelectorAll(':scope > .textbox-rotor > :is(.textbox-outline, .textbox-line, .textbox-warp)'));
    if (layers.length) box.style.position ||= 'relative';
    // A line has no text and is no higher than it is drawn.
    if (live[i].classList.contains('textbox-is-line')) {
      box.replaceChildren();
      box.style.padding = '0';
      box.style.height = `${(live[i] as HTMLElement).offsetHeight}px`;
    }
    // A shape's text stands in its text area, which the node view sets as the content's padding.
    const rotor = live[i].querySelector<HTMLElement>(':scope > .textbox-rotor');
    const content = rotor?.querySelector<HTMLElement>(':scope > .textbox-content');
    if (rotor && content?.style.padding) {
      const r = rotor.getBoundingClientRect(), c = content.getBoundingClientRect(), k = r.width / (rotor.offsetWidth || r.width) || 1;
      const cs = getComputedStyle(content);
      const side = (outer: number, inner: number, pad: string) => `${Math.max(0, Math.round(Math.abs(inner - outer) / k - rotor.clientLeft + parseFloat(pad)))}px`;
      box.style.padding = [side(r.top, c.top, cs.paddingTop), side(r.right, c.right, cs.paddingRight), side(r.bottom, c.bottom, cs.paddingBottom), side(r.left, c.left, cs.paddingLeft)].join(' ');
    }
    // Vertical text runs down the height its box has on the page.
    if (rotor && content?.style.writingMode) {
      box.style.writingMode = content.style.writingMode;
      box.style.boxSizing = 'border-box';
      box.style.height = `${rotor.offsetHeight}px`;
    }
    if (layers.some((l) => l.classList.contains('textbox-warp'))) {
      for (const c of Array.from(box.children) as HTMLElement[]) c.style.opacity = '0';
    }
    for (const l of layers) box.insertBefore(l.cloneNode(true), l.classList.contains('textbox-warp') ? null : box.firstChild);
  });
}

// A picture cut to an outline, soft or glowing, drawn as its node view has it: a box in the
// picture's place, which keeps its size, turn and mirror, holds the picture so dressed.
function dressPictures(host: HTMLElement): void {
  for (const img of Array.from(host.querySelectorAll<HTMLImageElement>('img[data-dress]'))) {
    const a = JSON.parse(img.dataset.dress!) as Record<string, unknown>;
    delete img.dataset.dress;
    const box = document.createElement('span'), s = box.style;
    s.cssText = img.style.cssText;
    for (const k of ['filter', 'opacity', 'object-view-box']) s.removeProperty(k);
    s.position ||= 'relative';
    s.display = 'inline-block';
    s.maxWidth = 'none';
    for (const k of Array.from(img.style)) if (!['filter', 'opacity', 'object-view-box'].includes(k)) img.style.removeProperty(k);
    img.style.cssText += ';display:block;width:100%;height:100%;max-width:none';
    img.replaceWith(box);
    box.appendChild(img);
    const look = dressPicture(img, a, a.width as number | null, a.height as number | null, (a.rotation as number) || 0);
    if (look && 'outlined' in look.dataset) for (const k of ['outline', 'outline-offset', 'box-shadow']) s.removeProperty(k);
  }
}

// The print engine turns `#id` links into jumps inside the PDF: bookmarks, headings and
// notes get ids, references and note anchors links, and an index its rows, which only
// its node view draws.
function printTargets(host: HTMLElement): void {
  const jump = (el: Element, id: string) => {
    const a = document.createElement('a');
    a.href = `#${id}`;
    a.style.cssText = 'color:inherit;text-decoration:inherit';
    a.append(...Array.from(el.childNodes));
    el.appendChild(a);
  };
  for (const b of Array.from(host.querySelectorAll<HTMLElement>('[data-bookmark]'))) {
    const name = b.dataset.bookmark ?? '';
    if (name && !host.querySelector(`[id="${CSS.escape(name)}"]`)) b.id = name;
  }
  for (const ref of Array.from(host.querySelectorAll<HTMLElement>('[data-cross-ref]'))) {
    if (ref.dataset.refLink === 'false' || ref.closest('a')) continue;
    const name = ref.dataset.crossRef ?? '';
    if (name) jump(ref, ref.dataset.refKind === 'note' ? `note-ref-${name}` : name);
  }
  for (const note of Array.from(host.querySelectorAll<HTMLElement>('[data-note-id]'))) note.id = `note-${note.dataset.noteId}`;
  for (const anchor of Array.from(host.querySelectorAll<HTMLElement>('[data-note-ref]'))) {
    anchor.id = `note-ref-${anchor.dataset.noteRef}`;
    if (host.querySelector(`[id="note-${CSS.escape(anchor.dataset.noteRef ?? '')}"]`)) jump(anchor, `note-${anchor.dataset.noteRef}`);
  }
  let targets = 0;
  for (const toc of Array.from(host.querySelectorAll<HTMLElement>('div[data-toc]'))) {
    const attrs = tocAttrsOf(toc), entries: TocEntry[] = attrs.entries ?? [];
    toc.classList.add('toc');
    const titleText = squash(toc.textContent);
    toc.replaceChildren();
    if (titleText) toc.appendChild(document.createElement('div')).className = 'toc-title';
    if (titleText) toc.firstElementChild!.textContent = titleText;
    if (titleText && toc.dataset.tocTitleStyle) (toc.firstElementChild as HTMLElement).dataset.style = toc.dataset.tocTitleStyle;
    drawIndexRows(toc, attrs, entries, (k) => {
      // Its bookmark is the file's or `linkIndexRows`' (buildBodyHtml).
      const { anchor } = entries[k];
      const target = anchor ? host.querySelector(`[data-bookmark="${CSS.escape(anchor)}"]`)?.closest<HTMLElement>(TEXT_BLOCKS) : null;
      const row = document.createElement(target ? 'a' : 'div');
      if (target) {
        target.id ||= `target-${++targets}`;
        row.setAttribute('href', `#${target.id}`);
        row.dataset.plain = ''; // the look is its level's, not a link's
      }
      return row;
    });
  }
}

// Whether anything in `el` is outside hidden text (hiddenText.ts): text, or a leaf element.
function showsText(el: Element): boolean {
  return Array.from(el.childNodes).some((n) => n instanceof Element
    ? n.getAttribute('data-hidden') !== 'true' && (!n.firstChild || showsText(n))
    : !!n.textContent);
}

const bordered = (o: PrintPdfOptions) => !!o.pageDecor?.border || !!o.sections?.some((s) => s.border);

const marksOf = (o: PrintPdfOptions, section: number) =>
  (section > 0 ? o.sections![section - 1].marks : null) ?? (o.pageDecor ? documentMarks(o.pageDecor) : { default: null });
const marked = (o: PrintPdfOptions) => hasMark(marksOf(o, 0)) || !!o.sections?.some((s) => s.marks && hasMark(s.marks));

// What a section's pages are decorated with (0 = the document's first), null where no page is.
function pageLook(o: PrintPdfOptions, section: number): PageLook | null {
  const decor = o.pageDecor;
  return bordered(o) || decor?.background || marked(o) ? sectionLook(o, section) : null;
}

function zoneSection(o: PrintPdfOptions, section: number): ZoneSection {
  const s = section > 0 ? o.sections![section - 1] : null;
  const zones = s ?? {
    header: o.headerDoc, headerFirst: o.headerFirstDoc ?? null, headerEven: o.headerEvenDoc ?? null,
    footer: o.footerDoc, footerFirst: o.footerFirstDoc ?? null, footerEven: o.footerEvenDoc ?? null,
    differentFirstPage: o.differentFirstPage === true, differentOddEven: o.differentOddEven === true,
  };
  const margins = s?.margins ?? o.margins, distances = s?.distances ?? o.hfDistances ?? DEFAULT_HF_DISTANCES;
  const { marginsFirst, distancesFirst } = (s ?? o.firstPage) ?? {};
  return {
    zones,
    size: pageDimsCm(s?.format ?? o.pageFormat ?? 'A4', s?.orientation ?? o.orientation),
    margins, distances,
    first: marginsFirst || distancesFirst ? { margins: marginsFirst ?? margins, distances: distancesFirst ?? distances } : undefined,
  };
}

// Whether the text of a section's first page stands between side margins of its own.
function ownSides(o: PrintPdfOptions, section: number): boolean {
  const { margins: m, first } = zoneSection(o, section);
  return !!first && (Math.abs(first.margins.left - m.left) > 0.01 || Math.abs(first.margins.right - m.right) > 0.01);
}

function sectionLook(o: PrintPdfOptions, section: number, kind: MarkKind = 'default'): PageLook {
  const s = section > 0 ? o.sections![section - 1] : null, decor = o.pageDecor;
  const { zones, size, first, ...rest } = zoneSection(o, section), mark = markOf(marksOf(o, section), kind, zones);
  const { margins, distances } = (kind === 'first' && first) || rest;
  const border = s?.border === false ? null : s?.border ?? decor?.border ?? null;
  return {
    size, margins, border,
    zones: zoneEdges(zones, distances, border),
    background: decor?.background ?? null,
    watermark: mark?.watermark ?? null,
    picture: mark?.picture ?? null,
  };
}

// The margins an `@page` leaves the engine once `strip` and `right` are the sheet's padding.
function pageMargin(m: PageMargins, strip: number, right: number): string {
  return `${m.top}cm ${m.right - right}cm ${m.bottom}cm ${m.left - Math.min(strip, m.left)}cm`;
}

type Widths = { rest: number[]; first: number[] };
/** The text width of each section on the page, px, and of its first page: a fraction off its paper's, and a line breaks elsewhere. */
function textWidths(o: PrintPdfOptions): Widths {
  const stated = [null, ...(o.sections ?? [])].map((_, i) => {
    const { size, margins, first } = zoneSection(o, i);
    return [margins, first?.margins ?? margins].map((m) => cmToPx(size.w - m.left - m.right));
  });
  const live = livePage(), found: number[][] = [];
  if (live) {
    // Chromium and WebKit cut lengths down to a 64th in the layout, but state them uncut.
    const cs = getComputedStyle(live), cut = !CSS.supports('-moz-appearance', 'none');
    const px = (v: string) => (cut ? Math.trunc((parseFloat(v) || 0) * 64 + 0.01) / 64 : parseFloat(v) || 0);
    const whole = px(cs.width) - (cs.boxSizing === 'border-box' ? px(cs.paddingLeft) + px(cs.paddingRight) : 0);
    for (const el of Array.from(live.children)) {
      if (el.matches('.ProseMirror-widget')) continue;
      if (!found.length || sectionOpenerEl(el)) found.push([]);
      else if (!stated[found.length - 1] || !ownSides(o, found.length - 1)) continue;
      const own = getComputedStyle(el);
      found[found.length - 1].push(whole - px(own.getPropertyValue('--sec-inset-left')) - px(own.getPropertyValue('--sec-inset-right')));
    }
  }
  // The engine lays out in 64ths of a px, a width cut to its last digit would fall one short.
  const measured = (width: number, i: number) => {
    const near = (found[i] ?? []).reduce((a, v) => (Math.abs(v - width) < Math.abs(a - width) ? v : a), 0);
    return Math.abs(near - width) < 3 ? Math.ceil(near * 64 - 0.1) / 64 : width;
  };
  return { rest: stated.map(([w], i) => measured(w, i)), first: stated.map(([, w], i) => measured(w, i)) };
}

// Marks the blocks that begin on a first page with side margins of its own, at its width for
// the measuring (`placeNotes`).
function markFirstPages(host: HTMLElement, o: PrintPdfOptions, widths: Widths): void {
  const live = livePage(), insets = getComputedStyle(document.documentElement).getPropertyValue('--pb-section-inset').split(',').map((g) => g.split('|').map(Number));
  if (!live) return;
  const sections = (root: Element) => Array.from(root.children).filter((el) => !el.matches('.ProseMirror-widget')).reduce<HTMLElement[][]>((all, el) => {
    if (sectionOpenerEl(el)) all.push([]);
    all[all.length - 1].push(el as HTMLElement);
    return all;
  }, [[]]);
  const copies = sections(host);
  sections(live).forEach((blocks, i) => {
    if (!copies[i] || i > (o.sections?.length ?? 0) || insets[i]?.length !== 4 || !ownSides(o, i)) return;
    // The page a block begins on shows in the inset it has there.
    const onFirst = (el: HTMLElement) => {
      const cs = getComputedStyle(el), [left, right, turn] = ['--sec-inset-left', '--sec-inset-right', '--sec-mirror'].map((p) => parseFloat(cs.getPropertyValue(p)) || 0);
      const off = (at: number) => Math.abs(left - turn - insets[i][at]) + Math.abs(right + turn - insets[i][at + 1]);
      return off(0) < off(2);
    };
    const count = blocks.findIndex((el) => !onFirst(el));
    for (const el of copies[i].slice(0, count < 0 ? undefined : count)) {
      el.dataset.printFirst = '';
      el.style.setProperty('--sec-inset-right', `${widths.rest[i] - widths.first[i]}px`);
    }
  });
}

// The measuring done, the engine's own page gives those blocks their width, `spare` px aside. What
// went on to the next page takes that one's, a table its own where there is room.
function settleFirstPages(host: HTMLElement, widths: Widths, spare: (section: number, first: boolean) => number): void {
  let index = 0, first = true;
  host.querySelectorAll('[data-print-section="0"]:not([data-print-shared], [data-print-after])').forEach((el) => el.removeAttribute('data-print-section'));
  for (const el of Array.from(host.children) as HTMLElement[]) {
    if (sectionOpenerEl(el)) [index, first] = [index + 1, true];
    if (el.dataset.printFirst != null) {
      const less = !first && el.matches('table') ? Math.max(0, widths.rest[index] - widths.first[index]) : 0;
      el.style.setProperty('--sec-inset-right', `${spare(index, first) + less}px`);
    }
    if (el.matches('.print-foot-breaks') || el.querySelector('.print-foot-breaks')) first = false;
  }
}

// The engine rounds a page's area to whole px: the right margin that gives the text `width`
// at least, cm, and the px it then has too many.
function fitRight(size: { w: number }, left: number, strip: number, right: number, width: number): { margin: number; spare: number } {
  const pads = cmToPx(strip + right), area = Math.ceil(width + pads - 0.01);
  return { margin: Math.max(right, size.w - (left - Math.min(strip, left)) - (area - 0.02) / cmToPx(1) + right), spare: Math.max(0, area - pads - width) };
}

// What a page's text area lends the last line's leading (`pageEnds`), from its bottom margin.
const lendBottom = (m: PageMargins, over: number): PageMargins => ({ ...m, bottom: Math.max(0, m.bottom - over / cmToPx(1)) });

// The margins of pages whose zones reach further than they do, as in the editor. The editor's own band also clears a frame's gap (Editor.svelte).
function clearOf(m: PageMargins, zones: Map<string, DrawnZone>, section: number, first: boolean, left: boolean): PageMargins {
  const band = getComputedStyle(document.documentElement).getPropertyValue('--pb-section-reach').split(',').slice(0, section + 1).pop()?.split('|').map(Number);
  if (band && isBand(band)) {
    const [top, bottom] = bandReach(band, first, left);
    return { ...m, top: top / PX_PER_CM, bottom: bottom / PX_PER_CM };
  }
  const reach = (edge: 'header' | 'footer') => zones.get(`${section}:${edge}${first ? 'First' : left ? 'Even' : ''}`)?.reach ?? 0;
  return { ...m, top: Math.max(m.top, reach('header')), bottom: Math.max(m.bottom, reach('footer')) };
}

// The room a section's pages gain where one's own footer, a field's text in one line there, stands lower than
// the section's, or its last line hangs past its area.
function spareRoom(ends: number[], sections: number, hangs: Map<number, number>): number[] {
  const live = livePage();
  const grid = live && readVerticalMargins(live).grid;
  return Array.from({ length: sections }, (_, i) => {
    const from = (ends[i - 1] ?? 0) + 1, count = Math.max(0, (ends[i] ?? 0) - from + 1);
    if (!grid) return 0;
    return Math.max(0, ...Array.from({ length: count }, (_, k) => (k ? grid.sectionReachOf(from + k)[1] - grid.reachOf(from + k)[1] : 0) + (hangs.get(from + k) ?? 0)));
  });
}

// The rules of a section's pages: margins, decoration and zones. `first` where the page
// named is the section's first one, `end` the last page it has in the editor.
function pageRules(o: PrintPdfOptions, zones: Map<string, DrawnZone>, section: number, name: string, first: boolean, end: number, strip: number, right: number, over: number, widths: Widths, page?: number): string {
  const look = sectionLook(o, section), { zones: z, first: opening } = zoneSection(o, section), m = look.margins;
  const fields = [...zones.values()].some((d) => d.boxes.length), decor = zones.size > 0 || !!pageLook(o, section) || !!o.marginArt?.size;
  const rule = (at: string, kind: '' | 'First' | 'Even', opens: boolean, left = false) => {
    const sheet = sectionLook(o, section, kind === 'First' ? 'first' : kind === 'Even' ? 'even' : 'default'), m = sheet.margins, swap = left && !!m.mirrored;
    const [header, footer] = ['header', 'footer'].map((z) => zones.get(`${section}:${z}${kind}`)).map((d) => (swap && d?.turned) || d);
    const l = swap ? m.right : m.left, r = fitRight(look.size, l, strip, right, (kind === 'First' ? widths.first : widths.rest)[section]).margin;
    const own = { ...lendBottom(clearOf(m, zones, section, kind === 'First', left), over), left: l, right: r };
    const engine = { top: cmToPx(own.top), right: cmToPx(r - right), bottom: cmToPx(own.bottom), left: cmToPx(l - Math.min(strip, l)) };
    const corner = decor ? ` ${decorBox(sheet, opens, swap, (o.marginArt?.get(at === ':first' ? 1 : page ?? 0) ?? '') + zoneSvg([header, footer], look.size, cmToPx(l)))}` : '';
    return `@page ${name}${at} { margin: ${pageMargin(own, strip, right)};${corner}${fields ? `\n${fieldBoxes(header, footer, look.size, engine, cmToPx(l))}` : ''} }`;
  };
  const ownFirst = z.differentFirstPage || !!opening, kind = first && ownFirst ? 'First' : '', leftKind = kind || (z.differentOddEven ? 'Even' : '');
  // A left page is one of an even number; the engine calls an even sheet left.
  const turned = (on: number) => ((shownPageNumbers().numbers[on - 1] ?? on) - on) % 2 !== 0;
  const sides = z.differentOddEven || m.mirrored || (first && opening?.margins.mirrored), opensLeft = sides && turned(1);
  return [
    rule('', kind, first),
    sides ? rule(turned(end) ? ':right' : ':left', leftKind, first, true) : '',
    !section && (ownFirst || look.border?.pages || o.marginArt?.has(1)) ? rule(':first', ownFirst ? 'First' : opensLeft ? leftKind : '', true, turned(1)) : '',
  ].join('\n');
}

// Parts a columns section before the first later list item that breaks the page, as
// columnsFlow.ts does; the part after it, null where no item breaks one.
function partAtItem(section: HTMLElement): HTMLElement | null {
  const range = document.createRange();
  const at = Array.from(section.querySelectorAll<HTMLElement>('li > [data-page-break-before="page"]')).find((el) => {
    range.setStart(section, 0);
    range.setEndBefore(el);
    return !el.closest('td, th') && !!range.toString();
  });
  if (!at) return null;
  let from: HTMLElement = at, rest: HTMLElement | null = null;
  while (from !== section) {
    const parent: HTMLElement = from.parentElement!, part = parent.cloneNode() as HTMLElement;
    if (parent.tagName === 'OL') part.setAttribute('start', String(liOrdinal(from) + (rest?.hasAttribute('data-item-rest') ? 1 : 0)));
    const after = Array.from(parent.childNodes);
    part.append(...(rest ? [rest] : []), ...after.slice(after.indexOf(from) + (rest ? 1 : 0)));
    // An item goes on without its label, unless the cut is before its first block.
    if (parent.tagName === 'LI' && parent.firstChild) part.setAttribute('data-item-rest', '');
    if (rest && !from.childNodes.length) from.remove();
    [from, rest] = [parent, part];
  }
  section.after(rest!);
  return rest;
}

// Marks each columns fragment a manual page break opens (columnsFlow.ts), `goesOn` where it
// goes on with the section before it.
function markColumnBreaks(host: HTMLElement): void {
  for (let el of host.querySelectorAll<HTMLElement>(':scope > .columns-node')) for (let rest = partAtItem(el); rest; rest = partAtItem(el)) el = rest;
  for (const el of Array.from(host.querySelectorAll<HTMLElement>(':scope > .columns-node'))) {
    if (!opensPage(el.firstElementChild)) continue;
    el.dataset.opensPage = '';
    if (columnSetup(el) === columnSetup(el.previousElementSibling)) el.dataset.goesOn = '';
  }
}

const breaksPage = (head: HTMLElement, el: HTMLElement) => head.dataset.pageBreakBefore === 'page' || el.dataset.pageBreakBefore === 'page';

const sheetOf = (o: PrintPdfOptions, section: number): string => Object.values(zoneSection(o, section).size).join();

// The paper and margins of a section's pages, as a key.
const paperOf = (o: PrintPdfOptions, section: number): string => {
  const { size, margins } = zoneSection(o, section);
  return JSON.stringify([size.w, size.h, margins.top, margins.right, margins.bottom, margins.left]);
};

// Whether a section's first page has margins, a header, footer or border its others do not.
function ownFirstPage(o: PrintPdfOptions, section: number): boolean {
  const { zones: z, first } = zoneSection(o, section), marks = marksOf(o, section);
  return !!first || !!sectionLook(o, section).border?.pages || (z.differentFirstPage && marks.first !== undefined)
    || (z.differentFirstPage && JSON.stringify([z.headerFirst, z.footerFirst]) !== JSON.stringify([z.header, z.footer]));
}

// The px a page of a section's has too many beside its text (`fitRight`).
function spareRight(o: PrintPdfOptions, section: number, first: boolean, strip: number, right: number, widths: Widths): number {
  const { size, margins, first: own } = zoneSection(o, section);
  return fitRight(size, ((first && own?.margins) || margins).left, strip, right, (first ? widths.first : widths.rest)[section]).spare;
}

// Whether a section that opens a page of its own has only that one.
const onOnePage = (ends: number[], blank: Set<number>, n: number) => ends[n] - ends[n - 1] - (blank.has(ends[n - 1] + 1) ? 1 : 0) === 1;

// The openers of the sections whose next page is of another kind than the one they open on:
// begun mid-page with other margins, zones or border, or with a first page of their own.
function carriedSections(host: HTMLElement, o: PrintPdfOptions, ends: number[]): HTMLElement[] {
  const sets = o.sections ?? [], blank = blankPages();
  const zones = (s: HfSet | null) => JSON.stringify(s
    ? [s.header, s.footer, s.differentOddEven && [s.headerEven, s.footerEven], s.border ?? null, s.marks ?? null]
    : [o.headerDoc, o.footerDoc, !!o.differentOddEven && [o.headerEvenDoc ?? null, o.footerEvenDoc ?? null], o.pageDecor?.border ?? null, null]);
  let index = 0;
  return (Array.from(host.children) as HTMLElement[]).filter((el, i) => {
    const head = sectionOpenerEl(el);
    if (!i && !head) return ends[0] > 1 && ownSides(o, 0);
    if (!head || index >= sets.length) return false;
    index++;
    if (breaksPage(head, el) || sheetOf(o, index) !== sheetOf(o, index - 1)) return !onOnePage(ends, blank, index) && ownFirstPage(o, index);
    const onFirst = ownSides(o, index - 1) && ends[index - 1] - (ends[index - 2] ?? 0) === 1;
    return onFirst || paperOf(o, index) !== paperOf(o, index - 1) || zones(sets[index - 1]) !== zones(sets[index - 2] ?? null);
  });
}

type Sides = [left: number, right: number];
// The pages of one name: their section, its one `page` where named apart, the cm they give up of their side margins, their own blocks and those of sections begun on them.
type NamedPages = { n: number; name: string; first: boolean; page?: number; give: Sides; own: HTMLElement[]; guests: { el: HTMLElement; section: number; off: Sides; first: boolean }[] };

// A later section prints on named pages of its own (paper, margins, zones), set on its
// top-level blocks; one opening mid-page takes them from the next page on, its blocks
// inset to its own side margins until then, unless its sheet differs: a new name breaks the page. `:first` matches no section's first page but the
// document's, so a first page unlike the others has a name of its own. The engine cuts what stands beside a
// page's area and shrinks all pages for it, so pages with a wider section's text on them give up that much
// of their margins, their own blocks inset by it (`give`), and those with anything `hung` into the margins all of them.
function sectionPages(host: HTMLElement, o: PrintPdfOptions, strip: number, right: number, zones: Map<string, DrawnZone>, ends: number[], over: number[], widths: Widths, hung: Set<number>): { rules: string; give: Sides } {
  const sets = o.sections ?? [];
  const base: NamedPages = { n: 0, name: '', first: true, give: [0, 0], own: [], guests: [] };
  if (!sets.length && !hung.size && !host.querySelector('[data-print-shared]')) return { rules: '', give: base.give };
  const rules: string[] = [], named = [base];
  const moved: { el: HTMLElement; from: Sides; before: NamedPages; after: NamedPages }[] = [];
  const blank = blankPages();
  // `opening`: the page is still the first of the section whose paper it is.
  let paper = 0, index = 0, name = '', opening = true;
  // The page a section's own pages take, `first` where it is the section's first one.
  const open = (n: number, first: boolean, kind = '', page?: number) => {
    name = `section${n}${kind}`;
    if (named.some((p) => p.name === name)) name += `x${named.length}`;
    named.push({ n, name, first, page, give: [0, 0], own: [], guests: [] });
    [paper, opening] = [n, first];
  };
  const sides = (n: number, first: boolean, page = ends[paper]): Sides => {
    const { margins, first: own } = zoneSection(o, n), { left, right: far, mirrored } = (first && own?.margins) || margins;
    return mirrored && page % 2 === 0 ? [far, left] : [left, far];
  };
  // Pages of one name share one inset: left and right ones too, and the document's own first one.
  const roomOf = ({ n, name, first, page }: NamedPages, i: number) => {
    const { margins, first: own } = zoneSection(o, n), m = (first && own?.margins) || margins;
    return page ? Infinity : !name && ownSides(o, 0) ? 0 : m.mirrored ? Math.min(m.left, m.right) - [strip, right][i] : Infinity;
  };
  for (const el of Array.from(host.children) as HTMLElement[]) {
    const head = sectionOpenerEl(el);
    let opens = el === host.firstElementChild;
    if (head && index < sets.length) {
      index++;
      if (breaksPage(head, el) || sheetOf(o, index) !== sheetOf(o, paper)) {
        opens = true;
        if (blank.has(ends[index - 1] + 1)) {
          const { size } = zoneSection(o, index - 1), empty = document.createElement('div');
          empty.dataset.printPage = `blank${index}`;
          el.before(empty);
          rules.push(`@page blank${index} { size: ${size.w}cm ${size.h}cm; ${decorBox({ ...sectionLook(o, index - 1), background: null, watermark: null, picture: null, border: null }, false)} ${fieldBoxes(undefined, undefined, size, { top: 0, right: 0, bottom: 0, left: 0 }, 0)} }`,
            `[data-print-page="blank${index}"] { page: blank${index}; }`);
        }
        const alone = onOnePage(ends, blank, index), more = !alone && ownFirstPage(o, index);
        open(index, alone || more, more ? 'first' : '');
      }
    }
    // Where the first page after a section's opening one starts (`placeNotes`), in a list too.
    const from = el.matches('[data-print-section]') ? el : el.querySelector<HTMLElement>('[data-print-section]');
    const set = () => {
      const on = named[named.length - 1];
      if (index === paper || el.matches('.print-foot')) on.own.push(el);
      else {
        const own = sides(index, true), page = sides(paper, opening);
        on.give = on.give.map((v, i) => Math.max(v, Math.min(page[i] - own[i], roomOf(on, i)))) as Sides;
        on.guests.push({ el, section: index, off: [own[0] - page[0], own[1] - page[1]], first: opening });
      }
    };
    // A list is set for the page it begins on, its items on the next one moved to that one's place.
    const within = !!from && from !== el, before = named[named.length - 1];
    if (within) set();
    if (within && name) el.dataset.printPage = name;
    if (from) open(Number(from.dataset.printSection), from === el && opens, from.dataset.printShared ? 'shared' : '', Number(from.dataset.printShared) || undefined);
    for (let at = from; at && at !== el; at = at.parentElement) {
      for (let e: Element | null = at.dataset.printSection ? at : at.nextElementSibling; e; e = e.nextElementSibling) {
        (e as HTMLElement).dataset.printPage = name;
        moved.push({ el: e as HTMLElement, from: before.guests.find((g) => g.el === el)?.off ?? [0, 0], before, after: named[named.length - 1] });
      }
    }
    if (!within) set();
    if (name && (!from || from === el)) el.dataset.printPage = name;
    if (el.matches('.print-foot-breaks') || el.querySelector('.print-foot-breaks')) opening = false;
    const way = index > 0 ? sets[index - 1].rtl : null;
    if (way != null && way !== o.rtl && el.classList.contains('columns-node')) el.dataset.colDir = way ? 'rtl' : 'ltr';
  }
  for (const on of named) if (hung.has(on.n)) {
    const page = sides(on.n, on.first, on.page ?? 1);
    on.give = on.give.map((v, i) => Math.max(v, Math.min(page[i] - [strip, right][i], roomOf(on, i)))) as Sides;
  }
  // A table's own margins, stated inline, leave the insets to be added.
  const addInsets = ({ style: s, tagName }: HTMLElement) => {
    if (tagName !== 'TABLE' || !(s.marginLeft || s.marginRight) || /--sec-inset/.test(s.marginLeft + s.marginRight)) return;
    const width = /^calc\(100% (.*)\)$/.exec(s.width)?.[1];
    if (width) s.width = `calc(100% ${width} - var(--sec-inset-left, 0px) - var(--sec-inset-right, 0px))`;
    s.marginLeft = `calc(var(--sec-inset-left, 0px) + ${s.marginLeft || '0px'})`;
    s.marginRight = `calc(var(--sec-inset-right, 0px) + ${s.marginRight || '0px'})`;
  };
  for (const { n, name, first, page, give, own, guests } of named) {
    const spareOf = (opens: boolean) => spareRight(o, n, opens, strip + give[0], right + give[1], widths);
    for (const { el, section, off: [left], first } of guests) {
      const start = cmToPx(left + give[0]), width = (first ? widths.first : widths.rest)[n];
      if (start) el.style.setProperty('--sec-inset-left', `${start}px`);
      addInsets(el);
      // The notes of a page that ends in a list stand at the page's own margin.
      for (const foot of left ? el.querySelectorAll<HTMLElement>('.print-foot') : []) foot.style.marginLeft = `${-cmToPx(left)}px`;
      el.style.setProperty('--sec-inset-right', `${width + spareOf(first) + cmToPx(give[1]) - cmToPx(left) - widths.first[section]}px`);
    }
    if (give[0] || give[1]) for (const el of own) {
      if (el.matches('.print-foot')) el.style.marginLeft = `${cmToPx(give[0])}px`;
      el.style.setProperty('--sec-inset-left', `${cmToPx(give[0])}px`);
      addInsets(el);
      const less = !first && el.matches('table[data-print-first]') ? Math.max(0, widths.rest[n] - widths.first[n]) : 0;
      el.style.setProperty('--sec-inset-right', `${spareOf(first) + less + cmToPx(give[1])}px`);
    }
    if (!name) continue;
    const { size, margins } = zoneSection(o, n);
    rules.push(`@page ${name} { size: ${size.w}cm ${size.h}cm; }`, pageRules(o, zones, n, name, first, page ?? ends[n], strip + give[0], right + give[1], over[n], widths, page));
    // The sheet's own clip would hold the text to the first page's width.
    if (paperOf(o, n) !== paperOf(o, 0) || margins.mirrored || ownSides(o, n) || give.some((v, i) => v !== base.give[i])) rules.push('.paper { overflow: visible !important; }');
    rules.push(`[data-print-page="${name}"] { page: ${name}; }`, `.paper .tiptap > [data-print-page="${name}"] { --sec-inset-right: ${spareOf(first)}px; }`);
  }
  for (const { el, from, before, after } of moved) {
    const by = from.map((v, i) => cmToPx(after.give[i] - before.give[i] - v));
    if (by.every((v) => Math.abs(v) < 0.01)) continue;
    // A row takes no margin.
    if (el.matches('tr')) {
      el.style.cssText += `;position:relative;left:${by[0]}px`;
      continue;
    }
    // Margins, as the engine shrinks all pages for what a relative place has hang out. An indent's own margin adds the inset in.
    const [start, end] = el.closest('[dir]')?.getAttribute('dir') === 'rtl' || (o.rtl && !el.closest('[dir]')) ? [by[1], by[0]] : by;
    for (const [side, px] of [['start', start], ['end', end]] as const) {
      if (el.style.getPropertyValue(`margin-inline-${side}`)) el.style.setProperty(`--sec-inset-${side}`, `${px}px`);
      else el.style.setProperty(`margin-inline-${side}`, `${px}px`);
    }
  }
  return { rules: rules.join('\n'), give: base.give };
}

// The print page's text where it differs from the editor's.
const TEXT_CSS = `/* generateHTML drops TipTap's .tableWrapper; mirror its (zero) margin. */
.paper .tiptap table { margin: 0; }
.paper .tiptap > table { width: calc(100% - var(--sec-inset-left, 0px) - var(--sec-inset-right, 0px)); margin: 0 var(--sec-inset-right, 0px) 0 var(--sec-inset-left, 0px); }
.paper .tiptap :is(tr:not(.print-parts), thead) { break-inside: avoid; }
/* The turned text of a cell a page cuts (takeCellMeasures), set as editor.css sets it. */
.paper .tiptap .print-turned { width: 100%; box-sizing: border-box; display: flex; flex-direction: column; writing-mode: vertical-rl; overflow: hidden; break-inside: avoid; }
.paper .tiptap .print-turned[data-flow="btLr"] { writing-mode: sideways-lr; }
.paper .tiptap .print-turned > * { flex: none; margin-right: var(--space-before, 0px) !important; margin-left: var(--space-after, 0px) !important; margin-inline: var(--ind, 0px) var(--ind-r, 0px) !important; padding-inline: 0 !important; }
.paper .tiptap .print-turned > :is(ol, ul) { padding-inline: 1.27cm 0 !important; }
/* A row breaks at any line. */
.paper .tiptap .print-parts > :is(td, th) { orphans: 1; widows: 1; }
.paper .tiptap thead { break-after: avoid; }
.paper .tiptap [data-widow-control="false"] { orphans: 1; widows: 1; }
/* Lines kept together; the counts keep Chromium from missing the place before a run of blocks kept with the next. */
.paper .tiptap :is(h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, [data-keep-lines="true"]):not(td *, th *, .columns-node *, [data-textbox] *) { break-inside: avoid; orphans: 99; widows: 99; }
.paper .tiptap [data-color] { color: var(--font-color, var(--color-page-text)) !important; }
/* Manual page break (breakBefore) → native page break; never on the first block (no blank leading page).
   As on the page, a list item takes one too, and in a columns section the fragment it opens;
   the one before it fills its columns in turn, as only a section's end balances them. */
.paper .tiptap > [data-page-break-before], .paper .tiptap li > [data-page-break-before]:not(td *, th *, .columns-node *, [data-textbox] *),
.paper .tiptap > [data-opens-page] { break-before: page; }
/* The engine cuts its columns itself, at each page. */
.paper .tiptap .columns-node { max-height: none !important; }
.paper .tiptap > .columns-node:has(+ [data-goes-on]) { column-fill: auto; }
.paper .tiptap > :is([data-page-break-before], .columns-node):first-child { break-before: auto; }
/* A heading, and any block set to, keeps with the next one. */
.paper .tiptap :is(h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, [data-keep-next="true"]):not([data-keep-next="false"], td *, th *, .columns-node *, [data-textbox] *) { break-after: avoid; }
.paper .tiptap table:is([data-keep-rows="true"], [data-keep-next="true"]) { break-inside: avoid; }
/* The line under or through a recorded change, which its decoration draws in the editor. */
.paper:not([data-plain-markup]) .tiptap .pm-insertion { text-decoration: underline; }
.paper:not([data-plain-markup]) .tiptap .pm-deletion { text-decoration: line-through; }
.column-resize-handle, .row-resize-handle, .textbox-hidden-mark, .is-editor-empty::before { display: none !important; }
/* The transparent ¶ is out of flow, yet a PDF keeps it as text. In a columns section the empty mark stays. */
.paper .tiptap :is(p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10):not(.columns-node *)::after { content: none !important; }
.paper .tiptap .columns-node :is(p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10)::after { content: ''; }
`;

// The side margin every page has, which goes into the sheet's padding.
const leastMargin = (o: PrintPdfOptions, side: 'left' | 'right') =>
  Math.min(...[null, ...(o.sections ?? [])].flatMap((_, i) => { const { margins, first } = zoneSection(o, i); return [margins, first?.margins ?? margins]; }).map((m) => (m.mirrored ? Math.min(m.left, m.right) : m[side])));

function printCss(o: PrintPdfOptions, review: boolean, host: HTMLElement, placed: boolean, padded: boolean, numbered: boolean, noted: boolean, drawn: Map<string, DrawnZone>, ends: number[], over: number[], widths: Widths, hung: Set<number>): string {
  const m = o.margins;
  // Explicit cm size (orientation baked into w/h) works for any format, unlike a CSS
  // size keyword such as A4/letter.
  const d = pageDimsCm(o.pageFormat ?? 'A4', o.orientation);
  const size = `${d.w}cm ${d.h}cm`;
  // The margin bar has to be paid for: the print engine clips to the page area, so a
  // strip comes out of the left page margin and the text gets it back as padding —
  // which leaves the text column exactly where it was. Measured, not assumed.
  // Frames, line numbers and hanging text stand in the side margins, so with any both go into
  // the padding (`padded`).
  const strip = padded ? leastMargin(o, 'left') : review ? Math.min(BAR_STRIP_CM, leastMargin(o, 'left')) : 0;
  const right = padded ? leastMargin(o, 'right') : 0;
  settleFirstPages(host, widths, (n, first) => spareRight(o, n, first, strip, right, widths));
  const later = sectionPages(host, o, strip, right, drawn, ends, over, widths, hung);
  const look = pageLook(o, 0);
  const fonts = [...drawn.values()].flatMap((z) => z.fonts).join('\n');
  return `${fonts}
${drawn.size ? numberStyle() : ''}
@page { size: ${size}; }
${pageRules(o, drawn, 0, '', false, ends[0] ?? 1, strip + later.give[0], right + later.give[1], over[0], widths)}
${m.mirrored || ownSides(o, 0) || later.give.some(Boolean) ? '.paper { overflow: visible !important; }\n' : ''}${later.rules}
/* Every fill and light colour as on the page, whatever the print dialog's background option says;
   both names, as older engines know the prefixed one alone. */
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
/* As high as its text: a page's height and the first block's space above would take a second sheet. */
html, body { height: auto; margin: 0; padding: 0; background: #fff; }
.paper { width: auto !important; padding-left: ${strip}cm !important;${padded ? ` padding-right: ${right}cm !important;` : ''} transform: none !important; box-shadow: none !important; background: #fff !important; }
.paper .tiptap { padding: 0 !important; min-height: 0 !important; background: none !important; box-shadow: none !important; color: var(--color-page-text) !important; }
.paper .tiptap > * { --sec-inset-right: ${spareRight(o, 0, false, strip, right, widths)}px; }
${review ? reviewPrintCss() : ''}${placed ? PLACES_CSS + WRAP_CSS : ''}${numbered ? NUMBERS_CSS : ''}${noted ? NOTES_CSS : ''}${look || drawn.size || o.marginArt?.size ? DECOR_CSS : ''}
${TEXT_CSS}`;
}

// An index row whose leading alone hangs past its page: the print engine would move it on, so
// its copy takes the room without that leading, which goes below it where the page runs on. Its
// line, set to the row's end, rises by as much and comes back down.
function tuckLastRows(host: HTMLElement): void {
  const live = livePage(), tocs = Array.from(live?.querySelectorAll<HTMLElement>('.toc') ?? []);
  const copies = Array.from(host.querySelectorAll<HTMLElement>('.toc'));
  if (!live || tocs.length !== copies.length) return;
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect(), zoom = drawnZoom(live);
  tocs.forEach((toc, i) => {
    const rows = Array.from(copies[i].querySelectorAll<HTMLElement>('.toc-entry'));
    // Where a wrapped row's leader starts is measured on the page (tableOfContents.ts lastLineRoom).
    toc.querySelectorAll<HTMLElement>('.toc-entry').forEach((row, k) => {
      const back = row.querySelector<HTMLElement>('.toc-leader')?.style.getPropertyValue('--leader-back');
      if (back) rows[k]?.querySelector<HTMLElement>('.toc-leader')?.style.setProperty('--leader-back', back);
    });
    if (toc.querySelector('.toc-cols') || toc.closest('td, th')) return;
    toc.querySelectorAll<HTMLElement>('.toc-entry').forEach((row, k) => {
      const below = leadingBelow(row);
      if (!below || !rows[k]) return;
      const box = row.getBoundingClientRect(), y = (v: number) => (v - base.top) / zoom + below / 2;
      if (y(box.bottom) <= grid.contentBottomOf(grid.pageAt(y(box.top)))) return;
      const after = parseFloat(getComputedStyle(row).marginBottom) || 0;
      rows[k].style.cssText += `;contain:size;height:${row.offsetHeight - below}px;top:${below / 2}px;margin-bottom:${after + below}px`;
    });
  });
}

const IN_TEXT = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10, ul, ol, table, .image-node, .textbox-node, .formula';
type Hanging = { any: boolean; sections: Set<number>; apart: Set<number> };
// What stands in the side margins on the page, where the engine would cut it: whether anything does, the sections with
// pages it reaches further out on than every page's own margins, and the pages no name shared with others has room for.
function hanging(o: PrintPdfOptions, ends: number[]): Hanging {
  const out: Hanging = { any: false, sections: new Set(), apart: new Set() };
  const live = livePage(), sheets = Array.from(live?.closest('.paper')?.querySelectorAll('.page-sheet') ?? [], (s) => s.getBoundingClientRect());
  if (!live || !sheets.length) return out;
  const grid = readVerticalMargins(live).grid, k = drawnZoom(live), top = live.getBoundingClientRect().top;
  const pads = [leastMargin(o, 'left'), leastMargin(o, 'right')], pages = new Map<number, { section: number; m: Sides; room: number }>();
  const pageOf = (page: number) => {
    const section = Math.max(0, ends.findIndex((e) => page <= e)), { margins, first } = zoneSection(o, section);
    const m = (page === (section ? ends[section - 1] + 1 : 1) && first?.margins) || margins;
    const is = { section, m: (m.mirrored && page % 2 === 0 ? [m.right, m.left] : [m.left, m.right]) as Sides, room: m.mirrored ? Math.min(m.left, m.right) : Infinity };
    pages.set(page, is);
    return is;
  };
  for (const el of live.querySelectorAll<HTMLElement>(IN_TEXT)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const page = grid.pageAt((r.top - top) / k + 1), sheet = sheets[page - 1];
    if (!sheet) continue;
    const { section, m, room } = pages.get(page) ?? pageOf(page), cs = /^(P|H\d+)$/.test(el.tagName) ? getComputedStyle(el) : null;
    const first = Math.min(0, parseFloat(cs?.textIndent ?? '') || 0), rtl = cs?.direction === 'rtl';
    const reach = [(r.left - sheet.left) / k + (rtl ? 0 : first), (sheet.right - r.right) / k + (rtl ? first : 0)].map((v) => v / cmToPx(1));
    if (reach.every((v, i) => m[i] - v < 1 / cmToPx(1))) continue;
    out.any = true;
    if (reach.every((v, i) => m[i] - v < pads[i] + 0.03)) continue;
    out.sections.add(section);
    if (reach.some((v, i) => m[i] - v > room + 0.03)) out.apart.add(page);
  }
  // The document's first page shares its name with the next ones, whatever its own margins.
  if (out.sections.has(0) && ownSides(o, 0)) out.apart.add(1);
  return out;
}

// Whether a later section's text may reach further out than one's own, on a page they share.
function widerAfter(o: PrintPdfOptions, section: number): boolean {
  const { margins, first } = zoneSection(o, section);
  return (o.sections ?? []).slice(section).some((_, k) => {
    const later = zoneSection(o, section + 1 + k), own = later.first?.margins ?? later.margins;
    return [margins, first?.margins ?? margins].some((m) => (!m.mirrored === !own.mirrored ? m.left - own.left > 0.01 || m.right - own.right > 0.01
      : Math.max(m.left, m.right) - Math.min(own.left, own.right) > 0.01));
  });
}

// Whether a section beginning mid-page has other side margins than the page, where the engine would cut its text too.
function sidesMeet(host: HTMLElement, o: PrintPdfOptions): boolean {
  let index = 0;
  return (Array.from(host.children) as HTMLElement[]).some((el) => {
    const head = sectionOpenerEl(el);
    if (!head || index >= (o.sections?.length ?? 0)) return false;
    index++;
    return !breaksPage(head, el) && new Set([index - 1, index].flatMap((i) => {
      const { margins, first } = zoneSection(o, i);
      return [margins, first?.margins ?? margins].map((m) => `${m.left} ${m.right}`);
    })).size > 1;
  });
}

// How wide each page's paper is, px: what reaches past it would shrink every page.
function printEdges(o: PrintPdfOptions, ends: number[]): (page: number) => number {
  return (page) => cmToPx(zoneSection(o, Math.max(0, ends.findIndex((e) => page <= e))).size.w);
}

// What the editor's paper sets for all its text: the line grid, halved spaces, the East Asian font, endnotes below it.
function paperLooks(quote: (s: string) => string): string {
  const paper = livePage()?.closest<HTMLElement>('.paper');
  if (!paper) return '';
  // Only where the first endnote holds the separator: none does behind collected footnotes.
  const first = paper.querySelector('.tiptap-host .note[data-note-kind="endnote"]');
  const vars = ['--grid-pitch', '--font-asian', '--bold-weight', '--bold-stroke'].map((p) => [p, paper.style.getPropertyValue(p)]).filter(([, v]) => v);
  for (const p of ['--endnote-rule', '--endnote-rule-on']) if (document.documentElement.style.getPropertyValue(p) === 'none') vars.push([p, 'none']);
  const side = document.documentElement.style.getPropertyValue('--endnote-rule-side');
  if (side && side !== '0 auto 0 0') vars.push(['--endnote-rule-side', side]);
  return ['data-line-grid', 'data-balance-spaces'].filter((a) => paper.hasAttribute(a)).map((a) => ` ${a}`).join('')
    + (first && getComputedStyle(first).getPropertyValue('--run-on') ? ' data-endnotes-run-on' : '')
    + (vars.length ? ` style="${quote(vars.map((v) => v.join(': ')).join('; '))}"` : '');
}

// The print page as one HTML string, for the browser's print dialog or Electron's printToPDF.
// `barred` pages keep what stands in their margins within the text.
async function printHtml(opts: PrintPdfOptions, barred = new Set<number>()): Promise<{ html: string; title: string }> {
  const o: PrintPdfOptions = {
    json: opts.json,
    fileName: opts.fileName,
    margins: opts.margins ?? DEFAULT_MARGINS,
    orientation: opts.orientation ?? 'portrait',
    pageFormat: opts.pageFormat ?? 'A4',
    headerDoc: opts.headerDoc ?? null,
    footerDoc: opts.footerDoc ?? null,
    headerFirstDoc: opts.headerFirstDoc ?? null,
    footerFirstDoc: opts.footerFirstDoc ?? null,
    differentFirstPage: opts.differentFirstPage ?? false,
    headerEvenDoc: opts.headerEvenDoc ?? null,
    footerEvenDoc: opts.footerEvenDoc ?? null,
    differentOddEven: opts.differentOddEven ?? false,
    sections: setPerSection([{ ...EMPTY_HF_SET, ...opts.firstPage, header: opts.headerDoc ?? null, footer: opts.footerDoc ?? null,
      headerEven: opts.headerEvenDoc ?? null, footerEven: opts.footerEvenDoc ?? null, differentOddEven: opts.differentOddEven ?? false }, ...(opts.sections ?? [])],
    (opts.json.content ?? []).filter(opensSectionJson).length + 1, opts.pageDecor?.border ?? null).slice(1),
    firstPage: opts.firstPage,
    rtl: opts.rtl ?? false,
    pageDecor: opts.pageDecor,
    hfDistances: opts.hfDistances,
    commentLabels: opts.commentLabels,
    printMarkup: opts.printMarkup,
    markupAttrs: opts.markupAttrs,
    spacingModel: opts.spacingModel,
    rulesOutside: opts.rulesOutside,
    flatStart: opts.flatStart,
    zoneTextThrough: opts.zoneTextThrough,
  };
  const title = (o.fileName ?? deriveFilename(o.json)).replace(/\.(odt|pdf)$/i, '');
  // The layers are Svelte DOM and generateHTML knows nothing of them, so this path
  // rebuilds the review markup from the marks the document itself carries.
  const host = document.createElement('div');
  host.innerHTML = buildBodyHtml(o.json, styleSheet(), true);
  const shiftPages = takePageShifts(host);
  markColumnBreaks(host);
  takeBreakSpaces(host);
  drawnShapes(host);
  tuckLastRows(host);
  takeCellMeasures(host);
  takeLoneRows(host);
  takeColumnCuts(host);
  takeColumnHyphens(host);
  takePageFields(host);
  takeNeighbourLooks(host);
  takeFlowFlags(host);
  keepShortBlocks(host);
  placeTabs(host);
  alignPictures(host);
  const ends = sectionEndPages(), hung = hanging(o, ends);
  const labels = (root: HTMLElement) => { materializeListMarkers(root); materializeOutlineLabels(root); };
  const margin = 'CSSMarginRule' in window ? marginFrames(labels) : null;
  const placed = placeFrames(host, printEdges(o, ends), margin ? { draw: margin.draw, barred } : undefined);
  o.marginArt = await margin?.done();
  // Each has a picture of its own, and so a name; the first has `:first`.
  for (const page of o.marginArt?.keys() ?? []) if (page > 1) hung.apart.add(page);
  if (placed) placeWraps(host);
  if (placed) tuckBlankLines(host);
  placeHoles(host);
  dressPictures(host);
  host.querySelectorAll('img').forEach((img) => duotoneDefs(img.style.filter, host));
  const numbered = placeLineNumbers(host);
  const sections = [null, ...(o.sections ?? [])].map((_, i) => zoneSection(o, i));
  const drawn = await drawZones(sections, labels, (opts.sections?.length ?? 0) + 1);
  // The editor hyphenates and picks its Han font by the language its host names, which the page's own need not match.
  const quote = (s: string) => esc(s).replace(/"/g, '&quot;'), text = livePage()?.parentElement;
  const spoken = `${text?.lang ? ` lang="${quote(text.lang)}"` : ''}${text?.style.hyphens === 'auto' ? ' style="hyphens: auto"' : ''}`;
  const tags = {
    paper: `<div class="paper ${inkClass(o.pageDecor?.background)}"${o.markupAttrs ?? ''}${o.spacingModel ? ` data-spacing-model="${o.spacingModel}"` : ''}${o.rulesOutside ? ' data-rules-outside' : ''}${o.flatStart ? ' data-flat-start' : ''}${o.zoneTextThrough ? ' data-zone-text-through' : ''}${paperLooks(quote)}>`,
    host: `<div class="tiptap-host"${o.rtl ? ' dir="rtl"' : ''}${spoken}>`,
  };
  takePartHeads(host);
  partRows(host);
  const widths = textWidths(o);
  const fill = pageEnds(), carried = carriedSections(host, o, ends);
  markFirstPages(host, o, widths);
  const spare = spareRoom(ends, sections.length, fill.hangs);
  const noted = !!host.querySelector('.note') || !!carried.length || fill.held > 0 || hung.apart.size > 0;
  if (noted) {
    numberNotes(host);
    const css = `${globalCss}\n${editorCss}\n${styleCss(styleSheet())}\n${TEXT_CSS}.paper .tiptap { padding: 0 !important; min-height: 0 !important; background: none !important; box-shadow: none !important; color: var(--color-page-text) !important; }${placed ? PLACES_CSS + WRAP_CSS : ''}${numbered ? NUMBERS_CSS : ''}${NOTES_CSS}`;
    await placeNotes(host, css, sections.map(({ size: d, margins, zones, first }, i) => {
      const height = (opens: boolean) => [false, true].map((left) => {
        const m = clearOf((opens && first?.margins) || margins, drawn, i, opens, left && zones.differentOddEven);
        return cmToPx(d.h - m.top - m.bottom) + spare[i];
      }) as [number, number];
      return { size: `${d.w} ${d.h}`, width: widths.rest[i], height: height(false), first: height(zones.differentFirstPage || !!first), spare: spare[i], alone: (ownSides(o, i) || (!!margins.mirrored && margins.left !== margins.right)) && widerAfter(o, i), apart: hung.apart,
        ...(ownSides(o, i) && { firstWidth: widths.first[i], firstPage: i ? ends[i - 1] + 1 + Number(blankPages().has(ends[i - 1] + 1)) : 1 }) };
    }), tags, fill, carried);
  }
  // A page the engine ends or begins itself has no name to draw its margins by.
  const nameless = [...o.marginArt?.keys() ?? []].filter((page) => page > 1 && !host.querySelector(`[data-print-shared="${page}"]`));
  if (nameless.length) return printHtml(opts, new Set([...barred, ...nameless]));
  shiftPages();
  // The editor's emphasis marks and their line growth, not the engine's (emphasisMarks.ts).
  wrapEmphasis(host);
  // Levels past six are custom elements to the engine; the role keeps them headings in a tagged PDF.
  host.querySelectorAll('h7, h8, h9, h10').forEach((h) => {
    h.setAttribute('role', 'heading');
    h.setAttribute('aria-level', h.tagName.slice(1));
  });
  const markup = o.printMarkup !== false;
  const comments = markup ? printedComments(host) : [];
  const review = markup && markReviewBlocks(host);
  const list = comments.length ? commentListHtml(comments, o.commentLabels ?? DEFAULT_COMMENT_LABELS) : '';
  // Before the body is read: the section pages tag its blocks.
  const plain = printCss(o, review, host, placed, placed || numbered || hung.any || sidesMeet(host, o), numbered, noted, drawn, ends, spare.map((v) => fill.over + v), widths, hung.sections);
  const art = drawn.size || o.marginArt?.size ? loadArt(plain, drawn) : null, css = art?.css ?? plain;

  // The print engine writes the page title as the PDF's and tags the text in the page's language.
  // The document's named styles follow the editor's, as its `#document-styles` element does.
  const lang = opts.info?.lang ? ` lang="${esc(opts.info.lang).replace(/"/g, '&quot;')}"` : '';
  const tab = document.documentElement.style.getPropertyValue('--tab-interval');
  const tabs = tab && parseFloat(tab) !== DEFAULT_TAB_INTERVAL_CM ? ` style="--tab-interval: ${tab}"` : '';
  const html =
    `<!doctype html><html data-theme="light"${lang}${tabs}><head><meta charset="utf-8"><title>${esc(opts.info?.title?.trim() || title)}</title>` +
    `<style>${globalCss}\n${editorCss}\n${styleCss(styleSheet())}\n${css}</style></head>` +
    `<body>${art?.body ?? ''}${tags.paper}${tags.host}<div class="tiptap" data-em-spans>${host.innerHTML}</div></div>${list}</div></body></html>`;
  return { html, title };
}

// The desktop app renders the print page to a PDF file directly; a browser can only
// open its print dialog, where "Save as PDF" gives crisp vector text with fonts embedded.
// There the engine draws the bookmarks from the headings; the info is added after.
export async function printPdf(opts: PrintPdfOptions): Promise<void> {
  const { html, title } = await printHtml(opts);
  if (desktopPrintToPdf) {
    let bytes = await desktopPrintToPdf(html, { outline: opts.bookmarks !== false });
    try {
      bytes = addPdfNavigation(bytes, { info: { ...opts.info, lang: undefined } });
    } catch (err) {
      console.warn('[pdf] document info not added:', err);
    }
    const sink = (window as { __edentextPdfSink?: (bytes: ArrayBuffer) => void }).__edentextPdfSink;
    if (sink) sink(bytes.slice().buffer);
    else await saveDocument(bytes, title + '.pdf', 'pdf');
    return;
  }
  const sink = printSink();
  if (sink) return sink(html);

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed; right:0; bottom:0; width:0; height:0; border:0; visibility:hidden;';
  document.body.appendChild(iframe);

  const idoc = iframe.contentDocument!;
  idoc.open();
  idoc.write(html);
  idoc.close();

  const cleanup = () => iframe.remove();
  const run = async () => {
    try { await idoc.fonts.ready; } catch { /* ignore */ }
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    iframe.contentWindow!.addEventListener('afterprint', cleanup, { once: true });
    iframe.contentWindow!.focus();
    iframe.contentWindow!.print();
    setTimeout(cleanup, 120000); // fallback if afterprint never fires
  };
  // The caller is long done: a failure here goes to it, not to the console alone.
  void run().catch((err) => { cleanup(); opts.onError?.(err); });
}
